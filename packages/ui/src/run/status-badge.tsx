import type { ExecutionStatus } from "@agentweave/agent-core";
import { Badge } from "@agentweave/ui/components/badge";
import { cn } from "@agentweave/ui/lib/utils";

const styles: Record<ExecutionStatus, { label: string; dot: string }> = {
  queued: { label: "Queued", dot: "bg-amber-500" },
  running: { label: "Running", dot: "bg-blue-500 motion-safe:animate-pulse" },
  waiting: { label: "Needs approval", dot: "bg-amber-500 motion-safe:animate-pulse" },
  completed: { label: "Completed", dot: "bg-emerald-500" },
  failed: { label: "Failed", dot: "bg-red-500" },
  cancelled: { label: "Cancelled", dot: "bg-neutral-400" },
};

export const statusLabel = (status: ExecutionStatus) => styles[status].label;

export function StatusBadge({ status }: { status: ExecutionStatus }) {
  const { label, dot } = styles[status];
  return (
    <Badge variant="outline" className="gap-1.5 font-normal">
      <span className={cn("size-2 rounded-full", dot)} />
      {label}
    </Badge>
  );
}
