import { createWorld } from "@workflow/world-postgres";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";

/** Names the workflow in apps/worker, from its path and function name. The crash test checks it. */
export const RUN_AGENT_WORKFLOW_ID = "workflow//./workflows/run-agent//runAgent";

/**
 * Connects to the queue that the worker reads. This process starts runs but never executes them.
 * `connectionString` must be the worker's database.
 */
export function connectWorkflow(connectionString: string) {
  const world = createWorld({ connectionString, skipWorkers: true });
  return {
    /** Starts the execution's run. Doing that twice is harmless. */
    startRun: async (executionId: string): Promise<void> => {
      try {
        await start({ workflowId: RUN_AGENT_WORKFLOW_ID }, [executionId], {
          world,
          hook: { token: `execution:${executionId}`, minRetention: "1 day" },
        });
      } catch (error) {
        if (!HookConflictError.is(error)) throw error;
      }
    },
    close: async (): Promise<void> => {
      await world.close?.();
    },
  };
}
