import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { TimeAgo } from "@/components/time-ago";
import { StopButton } from "@/components/stop-button";
import { WorkflowSteps } from "@/components/workflow-steps";
import { MessageResponse } from "@agentweave/ui/components/ai-elements/message";
import { Alert, AlertDescription, AlertTitle } from "@agentweave/ui/components/alert";
import { StatusBadge } from "@agentweave/ui/run/status-badge";
import { getWorkflowRun } from "@/lib/api";

export const metadata: Metadata = { title: "Workflow run" };

export default async function WorkflowRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await getWorkflowRun(id);
  if (!result.ok) return <FailedPage title="Workflow run" results={[result]} />;
  const { definition, input, status, output, error, startedBy, createdAt, steps } = result.data;
  const states = new Map(steps.map((step) => [step.id, step]));
  return (
    <>
      <PageHeader title={definition.name}>
        {status === "running" && <StopButton path={`/workflow-runs/${id}`} />}
      </PageHeader>
      <PageBody>
        {status === "running" && <AutoRefresh everyMs={1500} />}
        <div className="flex flex-col gap-2">
          <p className="flex flex-wrap items-center gap-3 text-muted-foreground text-sm">
            <StatusBadge status={status} />
            <span>
              Started by {startedBy} <TimeAgo date={createdAt} />
            </span>
          </p>
          <p className="whitespace-pre-wrap break-words">{input.prompt}</p>
        </div>
        {error && (
          <Alert variant="destructive">
            <AlertTitle>The workflow failed</AlertTitle>
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        )}
        <WorkflowSteps
          steps={definition.steps}
          render={({ id: stepId, agent }) => {
            const step = states.get(stepId);
            return (
              <div className="flex flex-col gap-2 text-sm">
                <p className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono">{stepId}</span>
                  {step && step.status !== "pending" && step.status !== "skipped" ? (
                    <StatusBadge status={step.status} />
                  ) : (
                    <span className="text-muted-foreground text-xs">
                      {step?.status === "skipped" ? "Skipped" : "Not started"}
                    </span>
                  )}
                </p>
                <p className="text-muted-foreground text-xs">{agent}</p>
                {step?.output && (
                  <p className="line-clamp-4 whitespace-pre-wrap break-words text-xs">
                    {step.output}
                  </p>
                )}
                {step?.executionId && (
                  <Link
                    href={`/runs/${step.executionId}`}
                    className="text-xs underline underline-offset-4"
                  >
                    {step.status === "waiting" ? "Decide about a tool call" : "Open this run"}
                  </Link>
                )}
              </div>
            );
          }}
        />
        {output !== null && (
          <section className="flex flex-col gap-3">
            <h2 className="font-medium text-sm">Answer</h2>
            <div className="rounded-lg border p-4">
              <MessageResponse>{output}</MessageResponse>
            </div>
          </section>
        )}
      </PageBody>
    </>
  );
}
