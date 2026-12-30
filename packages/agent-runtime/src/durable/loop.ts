import type {
  ExecutionError,
  HistoryMessage,
  JsonValue,
  TerminalEventDraft,
} from "@agentweave/agent-core";
import type { ModelMessage } from "ai";

// This file runs inside the Workflow SDK's sandbox, where Node.js modules are missing. It may only
// import types, and must do the same thing every time it is replayed.

/** The token of the queue hook that belongs to an execution's run. */
export function runToken(executionId: string): string {
  return `execution:${executionId}`;
}

export interface DurableToolCall {
  toolCallId: string;
  toolName: string;
  input: JsonValue;
  /** A person has to approve it first. */
  needsApproval?: boolean;
}

export interface DurablePlan {
  prompt: string;
  history?: HistoryMessage[] | undefined;
  maxSteps: number;
  timeoutMs: number;
}

/** The execution has already ended, for example because it was cancelled. */
export interface StepEnded {
  status: "ended";
}

/** The execution cannot go on. */
export interface StepFailed {
  status: "failed";
  error: ExecutionError;
}

export type ModelStepResult =
  | {
      status: "done";
      /** What to add to the messages before the tool results. */
      messages: ModelMessage[];
      toolCalls: DurableToolCall[];
      text: string;
      finishReason: string;
      durationMs: number;
    }
  | StepEnded
  | StepFailed;

export type ToolStepResult =
  /** `isError` means that the tool failed. The model sees why, and the run goes on. */
  | { status: "done"; output: JsonValue; isError: boolean; durationMs: number }
  | StepEnded
  | StepFailed;

/** `pending` means that a person still has to decide about some of the calls. */
export type ApprovalStepResult = { status: "done"; pending: boolean } | StepEnded;

/** The work of a run. Each call is saved by the Workflow SDK, and repeated if it is interrupted. */
export interface DurableLoopSteps {
  /** Returns null if there is nothing to run. */
  load(executionId: string): Promise<DurablePlan | null>;
  callModel(
    executionId: string,
    step: number,
    messages: ModelMessage[],
    remainingMs: number,
  ): Promise<ModelStepResult>;
  /** Asks a person about the calls, unless that has happened, and returns whether to wait. */
  requestApprovals(
    executionId: string,
    step: number,
    calls: DurableToolCall[],
  ): Promise<ApprovalStepResult>;
  callTool(
    executionId: string,
    step: number,
    call: DurableToolCall,
    remainingMs: number,
  ): Promise<ToolStepResult>;
  finish(executionId: string, outcome: TerminalEventDraft): Promise<void>;
}

/**
 * Resolves the next time that somebody wakes the run. May do so without a reason, and at once if
 * the run was woken before. Not one of the steps: the SDK saves the object that steps are called on.
 */
export type WaitUntilWoken = () => Promise<void>;

/** Runs an agent to its end, one saved step at a time. The same loop serves every agent. */
export async function runDurableLoop(
  executionId: string,
  steps: DurableLoopSteps,
  waitUntilWoken: WaitUntilWoken,
): Promise<void> {
  let outcome: TerminalEventDraft | null;
  try {
    outcome = await run(executionId, steps, waitUntilWoken);
  } catch (error) {
    // A step kept failing, for example because the database could not be reached for minutes.
    const message = error instanceof Error ? error.message : String(error);
    outcome = failed({ code: "durable_run_failed", message });
  }
  if (outcome) await steps.finish(executionId, outcome);
}

/** Returns how the run ended, or null if that is already recorded. */
async function run(
  executionId: string,
  steps: DurableLoopSteps,
  waitUntilWoken: WaitUntilWoken,
): Promise<TerminalEventDraft | null> {
  const plan = await steps.load(executionId);
  if (!plan) return null;
  const messages: ModelMessage[] = [
    ...(plan.history ?? []).map(({ role, text }) => ({ role, content: text })),
    { role: "user", content: plan.prompt },
  ];
  // Only working time counts. A run may be down for longer than its whole time limit.
  let remainingMs = plan.timeoutMs;

  for (let step = 1; step <= plan.maxSteps; step++) {
    if (remainingMs <= 0) return failed(timeoutError(plan.timeoutMs));
    const reply = await steps.callModel(executionId, step, messages, remainingMs);
    if (reply.status === "ended") return null;
    if (reply.status === "failed") return failed(reply.error);
    const { toolCalls, text, finishReason } = reply;
    if (toolCalls.length === 0) return { type: "agent.completed", data: { text, finishReason } };

    remainingMs -= reply.durationMs;
    if (remainingMs <= 0) return failed(timeoutError(plan.timeoutMs));

    // Waiting for a person can take days, and does not count towards the time limit.
    const asking = toolCalls.filter(({ needsApproval }) => needsApproval);
    while (asking.length > 0) {
      const approvals = await steps.requestApprovals(executionId, step, asking);
      if (approvals.status === "ended") return null;
      if (!approvals.pending) break;
      await waitUntilWoken();
    }

    const toolMs = remainingMs;
    const results = await Promise.all(
      toolCalls.map((call) => steps.callTool(executionId, step, call, toolMs)),
    );

    messages.push(...reply.messages);
    let longestMs = 0;
    for (const [index, result] of results.entries()) {
      if (result.status === "ended") return null;
      if (result.status === "failed") return failed(result.error);
      longestMs = Math.max(longestMs, result.durationMs);
      messages.push(toolMessage(toolCalls[index]!, result.output, result.isError));
    }
    remainingMs -= longestMs;
  }
  return failed({
    code: "max_steps_exceeded",
    message: `The agent did not finish within ${plan.maxSteps} steps.`,
  });
}

export function timeoutError(timeoutMs: number): ExecutionError {
  return { code: "timeout", message: `The execution exceeded its ${timeoutMs} ms time limit.` };
}

function failed(error: ExecutionError): TerminalEventDraft {
  return { type: "agent.failed", data: { error } };
}

function toolMessage(
  { toolCallId, toolName }: DurableToolCall,
  value: JsonValue,
  isError: boolean,
): ModelMessage {
  const output =
    typeof value === "string"
      ? { type: isError ? ("error-text" as const) : ("text" as const), value }
      : { type: isError ? ("error-json" as const) : ("json" as const), value };
  return { role: "tool", content: [{ type: "tool-result", toolCallId, toolName, output }] };
}
