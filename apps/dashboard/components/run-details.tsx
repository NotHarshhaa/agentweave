import type { ReactNode } from "react";
import { StatusBadge } from "@/components/status-badge";
import { TimeAgo } from "@/components/time-ago";
import { formatDuration, formatNumber } from "@/lib/format";
import type { RunView } from "@/lib/run-view";
import type { Agent, Run } from "@/lib/types";

interface RunDetailsProps {
  run: RunView;
  record: Run;
  agent: Agent | null;
  now: number | null;
}

export function RunDetails({ run, record, agent, now }: RunDetailsProps) {
  const end = run.completedAt ?? now;
  return (
    <div className="flex flex-col gap-6 p-4 text-sm">
      <dl className="flex flex-col gap-3">
        <Fact label="Status">
          <StatusBadge status={run.status} />
        </Fact>
        <Fact label="Agent">
          {agent?.name ?? record.agentId}{" "}
          <span className="text-muted-foreground">v{record.agentVersion}</span>
        </Fact>
        <Fact label="Started">
          <TimeAgo date={record.createdAt} />
        </Fact>
        <Fact label="Duration">{end ? formatDuration(run.startedAt, end) : "–"}</Fact>
        <Fact label="Input tokens">{formatNumber(run.usage.inputTokens)}</Fact>
        <Fact label="Output tokens">{formatNumber(run.usage.outputTokens)}</Fact>
      </dl>
      <Timeline run={run} now={end} />
      <div className="flex flex-col gap-1">
        <h2 className="text-muted-foreground text-xs">Run id</h2>
        <code className="break-all font-mono text-xs">{record.id}</code>
      </div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 truncate text-right tabular-nums">{children}</dd>
    </div>
  );
}

/** Shows when each model and tool call ran, as bars on a shared time axis. */
function Timeline({ run, now }: { run: RunView; now: string | number | null }) {
  if (!run.startedAt || now === null || run.steps.length === 0) return null;
  const start = new Date(run.startedAt).getTime();
  const total = Math.max(1, new Date(now).getTime() - start);
  const rows = run.steps.flatMap((step) => [
    {
      key: `step-${step.step}`,
      label: `Step ${step.step}`,
      color: "bg-foreground/70",
      from: step.startedAt,
      to: step.completedAt ?? now,
    },
    ...step.tools.map((tool) => ({
      key: `tool-${step.step}-${tool.id}`,
      label: tool.name,
      color:
        tool.status === "failed" || tool.status === "interrupted" ? "bg-red-500" : "bg-blue-500",
      from: tool.startedAt,
      to: tool.completedAt ?? now,
    })),
  ]);
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-muted-foreground text-xs">Timeline</h2>
      <ol className="flex flex-col gap-2.5">
        {rows.map(({ key, label, color, from, to }) => {
          const left = ((new Date(from).getTime() - start) / total) * 100;
          const width = ((new Date(to).getTime() - new Date(from).getTime()) / total) * 100;
          return (
            <li key={key} className="flex flex-col gap-1">
              <div className="flex justify-between gap-2 text-xs">
                <span className="truncate">{label}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {formatDuration(from, to)}
                </span>
              </div>
              <div className="relative h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className={`absolute inset-y-0 min-w-1 rounded-full ${color}`}
                  style={{ left: `${Math.min(left, 98)}%`, width: `${width}%` }}
                />
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
