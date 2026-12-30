import type { ExecutionStatus } from "@agentweave/agent-core";
import {
  BanIcon,
  CheckIcon,
  CircleDashedIcon,
  HandIcon,
  LoaderCircleIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@agentweave/ui/components/badge";

/** Told apart by their icons, not by color. What needs a look is a solid block. */
const styles: Record<
  ExecutionStatus,
  { label: string; icon: LucideIcon; solid?: boolean; motion?: string }
> = {
  queued: { label: "Queued", icon: CircleDashedIcon },
  running: { label: "Running", icon: LoaderCircleIcon, motion: "motion-safe:animate-spin" },
  waiting: { label: "Needs approval", icon: HandIcon, solid: true },
  completed: { label: "Completed", icon: CheckIcon },
  failed: { label: "Failed", icon: XIcon, solid: true },
  cancelled: { label: "Cancelled", icon: BanIcon },
};

export const statusLabel = (status: ExecutionStatus) => styles[status].label;

export function StatusBadge({ status }: { status: ExecutionStatus }) {
  const { label, icon: Icon, solid, motion } = styles[status];
  return (
    <Badge variant={solid ? "default" : "outline"} className="gap-1.5 font-normal">
      <Icon className={motion} />
      {label}
    </Badge>
  );
}
