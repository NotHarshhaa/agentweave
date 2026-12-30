import type { ReactNode } from "react";
import { StatusBadge } from "./status-badge";
import { formatDuration, formatNumber } from "./format";
import type { RunView, ToolCallView } from "./run-view";

interface RunDetailsProps {
  run: RunView;
  agentName: string;
  agentVersion?: number;
  /** When it was started, however the page wants to show that. */
  started?: ReactNode;
  id?: string;
  /** More about the run, below its tokens. */
  facts?: { label: string; value: ReactNode }[];
  /** The time that a run in progress has reached. */
  now: string | number | null;
}

export function RunDetails({
  run,
  agentName,
  agentVersion,
  started,
  id,
  facts = [],
  now,
}: RunDetailsProps) {
  const end = run.completedAt ?? now;
  return (
    <div className="flex flex-col gap-6 p-4 text-sm">
      <dl className="flex flex-col gap-3">
        <Fact label="Status">
          <StatusBadge status={run.status} />
        </Fact>
        <Fact label="Agent">
          {agentName}
          {agentVersion !== undefined && (
            <span className="text-muted-foreground"> v{agentVersion}</span>
          )}
        </Fact>
        {started && <Fact label="Started">{started}</Fact>}
        <Fact label="Duration">{end ? formatDuration(run.startedAt, end) : "–"}</Fact>
        <Fact label="Input tokens">{formatNumber(run.usage.inputTokens)}</Fact>
        <Fact label="Output tokens">{formatNumber(run.usage.outputTokens)}</Fact>
        {facts.map(({ label, value }) => (
          <Fact key={label} label={label}>
            {value}
          </Fact>
        ))}
      </dl>
      <Timeline run={run} now={end} />
      {id && (
        <div className="flex flex-col gap-1">
          <h2 className="text-muted-foreground text-xs">Run id</h2>
          <code className="break-all font-mono text-xs">{id}</code>
        </div>
      )}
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

const isFailed = ({ status }: ToolCallView) => status === "failed" || status === "interrupted";

/** Shows when each model and tool call ran, as bars on a shared time axis. */
function Timeline({ run, now }: { run: RunView; now: string | number | null }) {
  if (!run.startedAt || now === null || run.steps.length === 0) return null;
  const start = new Date(run.startedAt).getTime();
  const total = Math.max(1, new Date(now).getTime() - start);
  const rows = run.steps.flatMap((step) => [
    {
      key: `step-${step.step}`,
      label: `Step ${step.step}`,
      color: "bg-foreground",
      from: step.startedAt,
      to: step.completedAt ?? now,
    },
    ...step.tools.map((tool) => ({
      key: `tool-${step.step}-${tool.id}`,
      label: isFailed(tool) ? `${tool.name} (${tool.status})` : tool.name,
      color: isFailed(tool) ? "hatch border border-foreground bg-background" : "bg-foreground/45",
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
              <div className="relative h-2 overflow-hidden rounded-full bg-muted">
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
