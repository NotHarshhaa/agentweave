import type { ReactNode } from "react";
import { formatCost, formatDuration, formatNumber } from "@agentweave/ui/run/format";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@agentweave/ui/components/table";
import type { Usage } from "@/lib/types";

const duration = (ms: number | null) =>
  ms === null ? "–" : formatDuration(new Date(0).toISOString(), Math.round(ms));

export function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border p-4">
      <span className="text-muted-foreground text-sm">{label}</span>
      <span className="font-semibold text-2xl tabular-nums tracking-tight">{value}</span>
      {note && <span className="text-muted-foreground text-xs">{note}</span>}
    </div>
  );
}

/** A table whose first column says what the numbers in the others are about. */
function NumbersTable({
  title,
  columns,
  rows,
}: {
  title: string;
  columns: string[];
  rows: { key: string; cells: ReactNode[] }[];
}) {
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium text-sm">{title}</h2>
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              {columns.map((column, index) => (
                <TableHead key={column} className={index === 0 ? "pl-4" : "text-right last:pr-4"}>
                  {column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ key, cells }) => (
              <TableRow key={key}>
                {cells.map((cell, index) => (
                  <TableCell
                    key={columns[index]}
                    className={
                      index === 0
                        ? "pl-4 font-medium"
                        : "text-right text-muted-foreground tabular-nums last:pr-4"
                    }
                  >
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

export function UsageTables({ usage, byProject }: { usage: Usage; byProject: boolean }) {
  return (
    <>
      {byProject && (
        <NumbersTable
          title="Projects"
          columns={["Project", "Model calls", "Tokens", "Cost"]}
          rows={usage.projects.map((project) => ({
            key: project.projectId,
            cells: [
              project.projectId,
              formatNumber(project.calls),
              formatNumber(project.inputTokens + project.outputTokens),
              formatCost(project.cost),
            ],
          }))}
        />
      )}
      <NumbersTable
        title="Agents"
        columns={["Agent", "Runs", "Failed", "Median time", "Slowest 5%", "Tokens", "Cost"]}
        rows={usage.agents.map((agent) => ({
          key: `${agent.projectId}/${agent.agentId}`,
          cells: [
            byProject ? `${agent.projectId} / ${agent.agentId}` : agent.agentId,
            formatNumber(agent.runs),
            agent.runs > 0
              ? `${formatNumber(agent.failed)} (${Math.round((agent.failed / agent.runs) * 100)}%)`
              : "–",
            duration(agent.medianMs),
            duration(agent.p95Ms),
            formatNumber(agent.inputTokens + agent.outputTokens),
            formatCost(agent.cost),
          ],
        }))}
      />
      <NumbersTable
        title="Models"
        columns={["Model", "Calls", "Input tokens", "Output tokens", "Cost"]}
        rows={usage.models.map((model) => ({
          key: `${model.provider}/${model.modelId}`,
          cells: [
            <span key="name" className="font-mono text-xs">
              {model.provider}/{model.modelId}
            </span>,
            formatNumber(model.calls),
            formatNumber(model.inputTokens),
            formatNumber(model.outputTokens),
            model.callsWithoutPrice === model.calls ? "No price set" : formatCost(model.cost),
          ],
        }))}
      />
      <NumbersTable
        title="Why runs failed"
        columns={["Error", "Runs"]}
        rows={usage.errors.map(({ code, count }) => ({
          key: code,
          cells: [
            <span key="code" className="font-mono text-xs">
              {code}
            </span>,
            formatNumber(count),
          ],
        }))}
      />
    </>
  );
}
