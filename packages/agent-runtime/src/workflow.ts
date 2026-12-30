import { resumeHookOnWorld } from "@workflow/core/runtime/resume-hook";
import { createWorld } from "@workflow/world-postgres";
import { start } from "workflow/api";
import type { StartOptions } from "workflow/api";
import { HookConflictError, HookNotFoundError, WorkflowRunNotFoundError } from "workflow/errors";
import { runToken } from "./durable/loop.js";
import type { RunQueue } from "./durable/reconciler.js";

/** Names the workflow in apps/worker, from its path and function name. The crash test checks it. */
export const RUN_AGENT_WORKFLOW_ID = "workflow//./workflows/run-agent//runAgent";

/** Identifies the run of an execution, both to start it only once and to wake it. */
export { runToken } from "./durable/loop.js";

type World = NonNullable<StartOptions["world"]>;

/** The Workflow SDK as a queue of runs. At most one run belongs to an execution, by its token. */
export function workflowQueue(world: World): RunQueue {
  return {
    startRun: async (executionId) => {
      try {
        await start({ workflowId: RUN_AGENT_WORKFLOW_ID }, [executionId], {
          world,
          hook: { token: runToken(executionId), minRetention: "1 day" },
        });
      } catch (error) {
        if (!HookConflictError.is(error)) throw error;
      }
    },
    wakeRun: async (executionId) => {
      try {
        await resumeHookOnWorld(world, runToken(executionId), {});
      } catch (error) {
        // The run has ended, so there is nothing left to wake.
        if (!HookNotFoundError.is(error)) throw error;
      }
    },
    getRunState: async (executionId) => {
      try {
        const { runId } = await world.hooks.getByToken(runToken(executionId));
        const { status } = await world.runs.get(runId);
        return status === "pending" || status === "running" ? "active" : "ended";
      } catch (error) {
        if (HookNotFoundError.is(error) || WorkflowRunNotFoundError.is(error)) return "missing";
        throw error;
      }
    },
  };
}

/**
 * Connects to the queue that the worker reads. This process starts runs but never executes them.
 * `connectionString` must be the worker's database.
 */
export function connectWorkflow(connectionString: string) {
  const world = createWorld({ connectionString, skipWorkers: true });
  return {
    ...workflowQueue(world),
    close: async (): Promise<void> => {
      await world.close?.();
    },
  };
}
