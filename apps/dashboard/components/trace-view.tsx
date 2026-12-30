import { CircleAlertIcon } from "lucide-react";
import { formatDuration } from "@agentweave/ui/run/format";
import { cn } from "@agentweave/ui/lib/utils";
import type { Trace, TraceSpan } from "@/lib/types";

const kinds: Record<TraceSpan["kind"], { label: string; color: string }> = {
  run: { label: "Run", color: "bg-foreground" },
  model: { label: "Model call", color: "bg-foreground/45" },
  tool: {
    label: "Tool call",
    color: "hatch border border-foreground bg-background text-foreground",
  },
  approval: { label: "Waiting for a person", color: "border border-foreground bg-background" },
};

/** Every piece of work in a run, on a shared time axis. Each can be opened for its details. */
export function TraceView({ trace, until }: { trace: Trace; until: string }) {
  const start = Date.parse(trace.spans[0]!.startedAt);
  const end = Date.parse(trace.spans[0]!.endedAt ?? until);
  const total = Math.max(1, end - start);
  const shown = new Set(trace.spans.map(({ kind }) => kind));
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-wrap gap-4 text-muted-foreground text-xs">
        {(Object.keys(kinds) as TraceSpan["kind"][])
          .filter((kind) => shown.has(kind))
          .map((kind) => (
            <li key={kind} className="flex items-center gap-1.5">
              <span className={cn("size-2.5 rounded-sm", kinds[kind].color)} />
              {kinds[kind].label}
            </li>
          ))}
      </ul>
      <ol className="divide-y rounded-lg border">
        {trace.spans.map((span) => {
          const left = ((Date.parse(span.startedAt) - start) / total) * 100;
          const width =
            ((Date.parse(span.endedAt ?? until) - Date.parse(span.startedAt)) / total) * 100;
          return (
            <li key={span.id}>
              <details className="group">
                <summary className="grid cursor-pointer items-center gap-x-4 gap-y-1.5 px-4 py-2.5 text-sm hover:bg-muted/50 sm:grid-cols-[minmax(0,16rem)_1fr_5rem]">
                  <span
                    className={cn("flex min-w-0 items-center gap-1.5", span.parentId && "sm:pl-4")}
                  >
                    {span.error !== null && (
                      <CircleAlertIcon className="size-3.5 shrink-0 text-destructive" />
                    )}
                    <span className="truncate">{span.name}</span>
                  </span>
                  <span className="relative h-2.5 rounded-sm bg-muted">
                    <span
                      className={cn(
                        "absolute inset-y-0 min-w-1 rounded-sm",
                        kinds[span.kind].color,
                      )}
                      style={{
                        left: `${Math.min(left, 99)}%`,
                        width: `${Math.min(width, 100 - Math.min(left, 99))}%`,
                      }}
                    />
                  </span>
                  <span className="text-muted-foreground text-xs tabular-nums sm:text-right">
                    {span.endedAt ? formatDuration(span.startedAt, span.endedAt) : "Running"}
                  </span>
                </summary>
                <dl className="grid gap-x-4 gap-y-1 bg-muted/30 px-4 py-3 text-xs sm:grid-cols-[16rem_1fr] sm:pl-8">
                  {span.error !== null && <Detail name="error" value={span.error} />}
                  <Detail name="started" value={span.startedAt} />
                  {Object.entries(span.attributes).map(([name, value]) => (
                    <Detail key={name} name={name} value={String(value)} />
                  ))}
                </dl>
              </details>
            </li>
          );
        })}
      </ol>
      <p className="text-muted-foreground text-xs">
        Trace id <code className="break-all font-mono">{trace.id}</code>. A collector for
        OpenTelemetry gets the same trace if you set one up.
      </p>
    </div>
  );
}

function Detail({ name, value }: { name: string; value: string }) {
  return (
    <>
      <dt className="font-mono text-muted-foreground">{name}</dt>
      <dd className="min-w-0 break-all">{value}</dd>
    </>
  );
}
