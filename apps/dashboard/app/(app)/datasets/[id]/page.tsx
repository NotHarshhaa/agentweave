import { PencilIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EvaluationStart } from "@/components/evaluation-start";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { TimeAgo } from "@/components/time-ago";
import { Button } from "@agentweave/ui/components/button";
import { getAgents, getDataset, getEvaluationRuns } from "@/lib/api";
import { checkLabels, valueOf } from "@/lib/checks";

export const metadata: Metadata = { title: "Dataset" };

export default async function DatasetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [dataset, runs, agents] = await Promise.all([
    getDataset(id),
    getEvaluationRuns(id),
    getAgents(),
  ]);
  if (!dataset.ok || !runs.ok || !agents.ok) {
    return <FailedPage title="Dataset" results={[dataset, runs, agents]} />;
  }
  const { name, description, cases } = dataset.data.definition;
  const names = new Map(agents.data.agents.map((agent) => [agent.id, agent.name]));
  const targets = agents.data.agents.flatMap((agent) => [
    ...(agent.published ? [{ agentId: agent.id, draft: false, label: agent.name }] : []),
    ...(agent.hasDraft ? [{ agentId: agent.id, draft: true, label: `${agent.name} (draft)` }] : []),
  ]);
  return (
    <>
      <PageHeader title={name}>
        <Button size="sm" variant="outline" asChild>
          <Link href={`/datasets/${encodeURIComponent(id)}/edit`}>
            <PencilIcon /> Edit
          </Link>
        </Button>
      </PageHeader>
      <PageBody>
        <div className="flex flex-col gap-1">
          <h2 className="font-semibold text-2xl tracking-tight">{name}</h2>
          {description && <p className="text-muted-foreground">{description}</p>}
        </div>
        <EvaluationStart datasetId={id} targets={targets} />
        <section className="flex flex-col gap-3">
          <h2 className="font-medium text-sm">Recent tests</h2>
          {runs.data.runs.length === 0 && (
            <p className="text-muted-foreground text-sm">No agent was tested with it yet.</p>
          )}
          <ul className="flex flex-col gap-2">
            {runs.data.runs.map((run) => (
              <li
                key={run.id}
                className="relative flex items-center gap-3 rounded-lg border px-4 py-3 text-sm focus-within:border-ring hover:border-ring"
              >
                <Link
                  href={`/evaluation-runs/${run.id}`}
                  className="min-w-0 flex-1 truncate outline-none after:absolute after:inset-0"
                >
                  {names.get(run.agentId) ?? run.agentId}
                  {run.agentVersion !== null && ` version ${run.agentVersion}`}
                  {run.draft && " (draft)"}
                </Link>
                <span className="hidden text-muted-foreground text-xs sm:inline">
                  <TimeAgo date={run.createdAt} />
                </span>
                <span className="shrink-0 tabular-nums">
                  {run.status === "completed"
                    ? `${run.counts.passed} of ${run.counts.total} passed`
                    : run.status === "running"
                      ? "Running"
                      : "Cancelled"}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className="flex flex-col gap-3">
          <h2 className="font-medium text-sm">Cases</h2>
          <ul className="flex flex-col gap-2">
            {cases.map((item) => (
              <li key={item.id} className="flex flex-col gap-1 rounded-lg border p-4 text-sm">
                <span className="font-mono text-xs">{item.id}</span>
                <p className="line-clamp-3 whitespace-pre-wrap break-words">{item.input.prompt}</p>
                {item.checks.map((check, index) => (
                  <p key={index} className="break-words text-muted-foreground text-xs">
                    {checkLabels[check.type]}: {valueOf(check)}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        </section>
      </PageBody>
    </>
  );
}
