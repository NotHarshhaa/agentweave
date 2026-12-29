import type { TerminalEventDraft } from "@agentweave/agent-core";
import { runDurableLoop } from "@agentweave/agent-runtime/durable-loop";
import type { DurableLoopSteps } from "@agentweave/agent-runtime/durable-loop";
import { RetryableError } from "workflow";
import { getDurableSteps } from "../durable-steps";

/**
 * Runs any agent. Agents are data, so new ones need no new workflow and no rebuild. The path of
 * this file and the name of this function identify the workflow: see RUN_AGENT_WORKFLOW_ID.
 */
export async function runAgent(executionId: string): Promise<void> {
  "use workflow";
  await runDurableLoop(executionId, { load, callModel, callTool, finish });
}

// The SDK saves what each step returns. If the process dies first, it runs the step again.

async function load(...args: Parameters<DurableLoopSteps["load"]>) {
  "use step";
  return retryLater(() => getDurableSteps().load(...args));
}

async function callModel(...args: Parameters<DurableLoopSteps["callModel"]>) {
  "use step";
  return retryLater(() => getDurableSteps().callModel(...args));
}

async function callTool(...args: Parameters<DurableLoopSteps["callTool"]>) {
  "use step";
  return retryLater(() => getDurableSteps().callTool(...args));
}

async function finish(executionId: string, outcome: TerminalEventDraft) {
  "use step";
  await retryLater(() => getDurableSteps().finish(executionId, outcome));
}

// DurableSteps limits interruptions itself. These retries are for when the database is away, and
// together wait for at least 5 minutes.
load.maxRetries = 60;
callModel.maxRetries = 60;
callTool.maxRetries = 60;
finish.maxRetries = 60;

async function retryLater<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    // Another process has taken over this step. Reporting a result here could replace the real
    // one, so leave it time to finish.
    const superseded = (error as { code?: unknown }).code === "attempt_superseded";
    throw new RetryableError(error instanceof Error ? error.message : String(error), {
      retryAfter: superseded ? "1m" : "5s",
    });
  }
}
