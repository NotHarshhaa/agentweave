import { stepLevels } from "@agentweave/agent-core";
import type { WorkflowStep } from "@agentweave/agent-core";
import type { ReactNode } from "react";

/** The steps in the order they run. Those beside each other run at the same time. */
export function WorkflowSteps({
  steps,
  render,
}: {
  steps: WorkflowStep[];
  render: (step: WorkflowStep) => ReactNode;
}) {
  const levels = stepLevels(steps) ?? [steps];
  return (
    <ol className="flex flex-col">
      {levels.map((level, index) => (
        <li key={level.map(({ id }) => id).join()} className="flex flex-col">
          {index > 0 && <span aria-hidden className="mx-auto h-6 w-px bg-border" />}
          <div className="grid gap-3 sm:grid-flow-col sm:auto-cols-fr">
            {level.map((step) => (
              <div key={step.id} className="min-w-0 rounded-lg border bg-background p-4">
                {render(step)}
              </div>
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}
