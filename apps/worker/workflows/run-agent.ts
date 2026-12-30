import type { TerminalEventDraft } from "@agentweave/agent-core";
import { runDurableLoop, runToken } from "@agentweave/agent-runtime/durable-loop";
import type { DurableLoopSteps } from "@agentweave/agent-runtime/durable-loop";
import { createHook, RetryableError } from "workflow";
import { getWorkerServices } from "../worker-services";

/**
 * Runs any agent. Agents are data, so new ones need no new workflow and no rebuild. The path of
 * this file and the name of this function identify the workflow: see RUN_AGENT_WORKFLOW_ID.
 */
export async function runAgent(executionId: string): Promise<void> {
  "use workflow";
  // The run was started with this hook, so nobody can wake it too early.
  const hook = createHook({ token: runToken(executionId) });
  const waitUntilWoken = async () => {
    await hook;
  };
  const steps = { load, callModel, requestApprovals, callTool, finish };
  await runDurableLoop(executionId, steps, waitUntilWoken);
  await advanceWorkflow(executionId);
}

// The SDK saves what each step returns. If the process dies first, it runs the step again.

async function load(...args: Parameters<DurableLoopSteps["load"]>) {
  "use step";
  return retryLater(() => getWorkerServices().steps.load(...args));
}

async function callModel(...args: Parameters<DurableLoopSteps["callModel"]>) {
  "use step";
  return retryLater(() => getWorkerServices().steps.callModel(...args));
}

async function requestApprovals(...args: Parameters<DurableLoopSteps["requestApprovals"]>) {
  "use step";
  return retryLater(() => getWorkerServices().steps.requestApprovals(...args));
}

async function callTool(...args: Parameters<DurableLoopSteps["callTool"]>) {
  "use step";
  return retryLater(() => getWorkerServices().steps.callTool(...args));
}

async function finish(executionId: string, outcome: TerminalEventDraft) {
  "use step";
  await retryLater(() => getWorkerServices().steps.finish(executionId, outcome));
}

/** Starts what comes next in the workflow or evaluation that the execution belongs to, if any. */
async function advanceWorkflow(executionId: string) {
  "use step";
  await retryLater(() => getWorkerServices().advanceAfter(executionId));
}

// DurableSteps limits interruptions itself. These retries are for when the database is away, and
// together wait for at least 5 minutes.
load.maxRetries = 60;
callModel.maxRetries = 60;
requestApprovals.maxRetries = 60;
callTool.maxRetries = 60;
finish.maxRetries = 60;
advanceWorkflow.maxRetries = 60;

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
