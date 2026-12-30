import { PencilIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { TimeAgo } from "@/components/time-ago";
import { WorkflowStart } from "@/components/workflow-start";
import { WorkflowSteps } from "@/components/workflow-steps";
import { Button } from "@agentweave/ui/components/button";
import { StatusBadge } from "@agentweave/ui/run/status-badge";
import { getAgents, getWorkflow, getWorkflowRuns } from "@/lib/api";

export const metadata: Metadata = { title: "Workflow" };

export default async function WorkflowPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [workflow, runs, agents] = await Promise.all([
    getWorkflow(id),
    getWorkflowRuns(id),
    getAgents(),
  ]);
  if (!workflow.ok || !runs.ok || !agents.ok) {
    return <FailedPage title="Workflow" results={[workflow, runs, agents]} />;
  }
  const { name, description, steps } = workflow.data.definition;
  const names = new Map(agents.data.agents.map((agent) => [agent.id, agent.name]));
  return (
    <>
      <PageHeader title={name}>
        <Button size="sm" variant="outline" asChild>
          <Link href={`/workflows/${encodeURIComponent(id)}/edit`}>
            <PencilIcon /> Edit
          </Link>
        </Button>
      </PageHeader>
      <PageBody>
        <div className="flex flex-col gap-1">
          <h2 className="font-semibold text-2xl tracking-tight">{name}</h2>
          {description && <p className="text-muted-foreground">{description}</p>}
        </div>
        <WorkflowStart id={id} />
        <WorkflowSteps
          steps={steps}
          render={(step) => (
            <div className="flex flex-col gap-1">
              <p className="flex flex-wrap justify-between gap-x-3 text-sm">
                <span className="font-mono">{step.id}</span>
                <span className="text-muted-foreground">
                  {names.get(step.agent) ?? `${step.agent} (missing)`}
                </span>
              </p>
              <p className="line-clamp-3 whitespace-pre-wrap break-words text-muted-foreground text-xs">
                {step.prompt}
              </p>
            </div>
          )}
        />
        <section className="flex flex-col gap-3">
          <h2 className="font-medium text-sm">Recent runs</h2>
          {runs.data.runs.length === 0 && (
            <p className="text-muted-foreground text-sm">It has not run yet.</p>
          )}
          <ul className="flex flex-col gap-2">
            {runs.data.runs.map((run) => (
              <li
                key={run.id}
                className="relative flex items-center gap-3 rounded-lg border px-4 py-3 text-sm hover:border-ring"
              >
                <Link
                  href={`/workflow-runs/${run.id}`}
                  className="min-w-0 flex-1 truncate after:absolute after:inset-0"
                >
                  {run.input.prompt}
                </Link>
                <span className="hidden text-muted-foreground text-xs sm:inline">
                  <TimeAgo date={run.createdAt} />
                </span>
                <StatusBadge status={run.status} />
              </li>
            ))}
          </ul>
        </section>
      </PageBody>
    </>
  );
}
