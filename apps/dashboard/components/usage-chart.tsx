"use client";

import type { UsageReport } from "@agentweave/agent-core";
import { useState } from "react";
import { Button } from "@agentweave/ui/components/button";
import { cn } from "@agentweave/ui/lib/utils";
import { formatCost, formatNumber } from "@agentweave/ui/run/format";

const metrics = {
  cost: { label: "Cost", format: formatCost, of: (day: Day) => day.cost },
  tokens: {
    label: "Tokens",
    format: formatNumber,
    of: (day: Day) => day.inputTokens + day.outputTokens,
  },
};
type Day = UsageReport["days"][number];
type Metric = keyof typeof metrics;

const formatDay = (day: string) =>
  new Date(day).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** One bar for each day. */
export function UsageChart({ days }: { days: Day[] }) {
  // Without prices, only the tokens say something.
  const [metric, setMetric] = useState<Metric>(
    days.some(({ cost }) => cost > 0) ? "cost" : "tokens",
  );
  const [active, setActive] = useState<Day | null>(null);
  const { format, of } = metrics[metric];
  const highest = Math.max(...days.map(of));
  const shown = active ?? days.at(-1)!;

  return (
    <figure className="flex flex-col gap-6 border p-6">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="section-title flex-1 sm:flex-none">{metrics[metric].label} per day</span>
        <span
          className="order-last w-full text-muted-foreground tabular-nums sm:order-none sm:w-auto sm:flex-1"
          aria-live="polite"
        >
          {formatDay(shown.day)}: {format(of(shown))} · {formatNumber(shown.calls)} model calls
        </span>
        <span className="flex gap-1">
          {(Object.keys(metrics) as Metric[]).map((name) => (
            <Button
              key={name}
              size="sm"
              variant={name === metric ? "default" : "outline"}
              aria-pressed={name === metric}
              onClick={() => setMetric(name)}
            >
              {metrics[name].label}
            </Button>
          ))}
        </span>
      </figcaption>
      <div className="flex gap-3">
        <div className="flex h-56 w-14 shrink-0 flex-col justify-between text-right text-muted-foreground text-xs tabular-nums">
          <span>{format(highest)}</span>
          <span>{format(0)}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="flex h-56 items-stretch gap-0.5 border-y border-t-dashed"
            role="img"
            aria-label={`${metrics[metric].label} per day. The table below has the numbers.`}
            onPointerLeave={() => setActive(null)}
          >
            {days.map((day) => (
              <div
                key={day.day}
                className="group flex min-w-0 flex-1 items-end justify-center hover:bg-muted"
                onPointerEnter={() => setActive(day)}
              >
                <div
                  className={cn(
                    "w-full max-w-6",
                    // The day that the numbers above are about.
                    day === shown ? "bg-foreground" : "bg-foreground/45",
                  )}
                  style={{
                    height: highest > 0 ? `${(of(day) / highest) * 100}%` : 0,
                    minHeight: of(day) > 0 ? 2 : 0,
                  }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-muted-foreground text-xs">
            <span>{formatDay(days[0]!.day)}</span>
            {days.length > 1 && <span>{formatDay(days.at(-1)!.day)}</span>}
          </div>
        </div>
      </div>
      <details className="text-sm">
        <summary className="w-fit cursor-pointer text-muted-foreground">Show as a table</summary>
        <div className="mt-2 max-h-64 overflow-auto">
          <table className="w-full max-w-md text-left tabular-nums">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 font-normal">Day (UTC)</th>
                <th className="py-1 text-right font-normal">Calls</th>
                <th className="py-1 text-right font-normal">Tokens</th>
                <th className="py-1 text-right font-normal">Cost</th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((day) => (
                <tr key={day.day}>
                  <td className="py-1">{day.day}</td>
                  <td className="py-1 text-right">{formatNumber(day.calls)}</td>
                  <td className="py-1 text-right">{formatNumber(metrics.tokens.of(day))}</td>
                  <td className="py-1 text-right">{formatCost(day.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
