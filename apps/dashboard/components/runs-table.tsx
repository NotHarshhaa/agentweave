import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { StatusBadge } from "@agentweave/ui/run/status-badge";
import { TimeAgo } from "@/components/time-ago";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@agentweave/ui/components/table";
import { formatCost, formatDuration, formatNumber } from "@agentweave/ui/run/format";
import { isActive } from "@/lib/types";
import type { RunSummary } from "@/lib/types";

interface RunsTableProps {
  runs: RunSummary[];
  agentNames: Record<string, string>;
  empty?: string;
}

export function RunsTable({ runs, agentNames, empty = "No runs yet." }: RunsTableProps) {
  if (runs.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground text-sm">
        {empty}
      </p>
    );
  }
  return (
    <div className="@container overflow-hidden rounded-lg border">
      {runs.some((run) => isActive(run.status)) && <AutoRefresh />}
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Prompt</TableHead>
            <TableHead className="w-32">Status</TableHead>
            <TableHead className="hidden w-36 md:table-cell">Agent</TableHead>
            <TableHead className="hidden w-24 text-right @3xl:table-cell">Duration</TableHead>
            <TableHead className="hidden w-24 text-right @3xl:table-cell">Tokens</TableHead>
            <TableHead className="hidden w-24 text-right @4xl:table-cell">Cost</TableHead>
            <TableHead className="hidden w-28 pr-4 text-right sm:table-cell">Started</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {runs.map((run) => (
            <TableRow key={run.id} className="relative">
              <TableCell className="truncate pl-4 font-medium">
                <Link href={`/runs/${run.id}`} className="after:absolute after:inset-0">
                  {run.input.prompt}
                </Link>
              </TableCell>
              <TableCell>
                <StatusBadge status={run.status} />
              </TableCell>
              <TableCell className="hidden truncate text-muted-foreground md:table-cell">
                {agentNames[run.agentId] ?? run.agentId}
              </TableCell>
              <TableCell className="hidden text-right text-muted-foreground tabular-nums @3xl:table-cell">
                {run.completedAt ? formatDuration(run.startedAt, run.completedAt) : "–"}
              </TableCell>
              <TableCell className="hidden text-right text-muted-foreground tabular-nums @3xl:table-cell">
                {formatNumber(run.usage.totalTokens)}
              </TableCell>
              <TableCell className="hidden text-right text-muted-foreground tabular-nums @4xl:table-cell">
                {formatCost(run.cost)}
              </TableCell>
              <TableCell className="hidden pr-4 text-right text-muted-foreground sm:table-cell">
                <TimeAgo date={run.createdAt} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export const namesById = (agents: { id: string; name: string }[]) =>
  Object.fromEntries(agents.map(({ id, name }) => [id, name]));
