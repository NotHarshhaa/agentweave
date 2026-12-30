import { CircleAlertIcon, TriangleAlertIcon } from "lucide-react";
import { formatCost } from "@agentweave/ui/run/format";
import { cn } from "@agentweave/ui/lib/utils";
import type { Budget } from "@/lib/types";

/** From here on, people should know that a budget is about to run out. */
const WARN_AT = 0.8;

export function budgetScope({ projectId, agentId }: Budget): string {
  if (agentId) return `Agent ${agentId} in ${projectId}`;
  return projectId ? `Project ${projectId}` : "Whole organization";
}

/** How much of a budget is used up in the current period. */
export function BudgetMeter({ budget }: { budget: Budget }) {
  const { spent, limit, period } = budget;
  const share = spent / limit;
  const full = share >= 1;
  const near = share >= WARN_AT && !full;
  return (
    <div className="flex min-w-56 flex-1 flex-col gap-1.5 text-sm">
      <div className="flex flex-wrap justify-between gap-x-4">
        <span className="font-medium">{budgetScope(budget)}</span>
        <span className="text-muted-foreground tabular-nums">
          {formatCost(spent)} of {formatCost(limit)} {period === "day" ? "today" : "this month"}
        </span>
      </div>
      <div
        role="meter"
        aria-label={`Budget used: ${budgetScope(budget)}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(share * 100))}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn(
            "h-full rounded-full bg-[#257de0] dark:bg-[#338ced]",
            near && "bg-amber-500 dark:bg-amber-500",
            full && "bg-red-500 dark:bg-red-500",
          )}
          style={{ width: `${Math.min(100, share * 100)}%` }}
        />
      </div>
      {(near || full) && (
        <span className="flex items-center gap-1.5 text-xs">
          {full ? (
            <CircleAlertIcon className="size-3.5" />
          ) : (
            <TriangleAlertIcon className="size-3.5" />
          )}
          {full
            ? `Used up. No model calls until the next ${period}, or until the limit is raised.`
            : "Almost used up."}
        </span>
      )}
    </div>
  );
}
