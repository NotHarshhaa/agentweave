import { randomUUID } from "node:crypto";
import {
  AttemptSupersededError,
  ExecutionEndedError,
  InvalidExecutionTransitionError,
} from "./errors.js";
import type {
  ExecutionEvent,
  ExecutionEventDraft,
  ExecutionRecord,
  ToolInvocationRecord,
} from "./execution.js";
import type { JsonValue } from "./json.js";
import { isTerminalStatus } from "./lifecycle.js";

/** One model call. */
export interface ModelWork {
  type: "model";
  step: number;
}

/** One tool call that the model asked for in `step`. */
export interface ToolWork {
  type: "tool";
  step: number;
  toolCallId: string;
  toolName: string;
  input: JsonValue;
}

/** Work that may have to run again because the process doing it died. */
export type AttemptWork = ModelWork | ToolWork;

/** One try at some work. Only the latest attempt may add to the history. */
export interface Attempt {
  executionId: string;
  work: AttemptWork;
  /** 1 for the first try. More means that earlier ones were interrupted. */
  number: number;
}

export type AttemptStart =
  | { status: "started"; attempt: Attempt }
  /** An earlier attempt recorded how this tool call ended. Use that instead of running it again. */
  | { status: "finished"; invocation: ToolInvocationRecord };

export type TimedEventDraft = ExecutionEventDraft & { timestamp: string };

export type TerminalEventDraft = Extract<
  ExecutionEventDraft,
  { type: "agent.completed" | "agent.failed" | "execution.cancelled" }
>;

/** Events that an attempt may add: the first two for a model call, the others for a tool call. */
export type AttemptEventDraft = Extract<
  TimedEventDraft,
  {
    type:
      "agent.output.delta" | "agent.step.completed" | "tool.call.completed" | "tool.call.failed";
  }
>;

/**
 * Decides whether work may start, and which events record that. Stores call this while they hold
 * the execution's lock. `invocation` is what is stored about the tool call, if anything.
 */
export function planAttempt(
  execution: ExecutionRecord,
  work: AttemptWork,
  invocation: ToolInvocationRecord | null,
): { start: AttemptStart; events: ExecutionEventDraft[] } {
  assertNotEnded(execution);
  if (execution.status === "waiting") {
    throw new InvalidExecutionTransitionError(
      `Execution "${execution.id}" waits for an approval and cannot start other work.`,
    );
  }
  const current = execution.currentStep ?? { step: 0, attempt: 0 };
  const lastAllowed = work.type === "model" ? current.step + 1 : current.step;
  if (work.step > lastAllowed) {
    throw new InvalidExecutionTransitionError(
      `Execution "${execution.id}" is at step ${current.step} and cannot start a ${work.type} call of step ${work.step}.`,
    );
  }
  if (work.step < current.step) throw new AttemptSupersededError(execution.id, work.step);
  if (invocation && invocation.status !== "running") {
    return { start: { status: "finished", invocation }, events: [] };
  }

  const earlier =
    work.type === "tool"
      ? (invocation?.attempts ?? 0)
      : work.step === current.step
        ? current.attempt
        : 0;
  const number = earlier + 1;
  const attempt = number > 1 ? { attempt: number } : {};

  const events: ExecutionEventDraft[] = [];
  if (execution.status === "queued") {
    events.push({ type: "execution.started", data: { model: execution.agent.model } });
  }
  if (work.type === "model") {
    events.push({ type: "agent.step.started", data: { step: work.step, ...attempt } });
  } else {
    const { step, toolCallId, toolName, input } = work;
    events.push({
      type: "tool.call.started",
      data: { step, toolCallId, toolName, input, ...attempt },
    });
  }
  return {
    start: { status: "started", attempt: { executionId: execution.id, work, number } },
    events,
  };
}

/** Throws unless `attempt` is the latest one for its work and the events belong to it. */
export function assertAttemptMayAppend(
  execution: ExecutionRecord,
  { work, number }: Attempt,
  invocation: ToolInvocationRecord | null,
  events: readonly AttemptEventDraft[],
): void {
  assertNotEnded(execution);
  const { currentStep } = execution;
  const isLatest =
    currentStep?.step === work.step &&
    (work.type === "model"
      ? currentStep.attempt === number
      : invocation?.status === "running" && invocation.attempts === number);
  if (!isLatest) throw new AttemptSupersededError(execution.id, work.step);

  const stray = events.find((event) => !belongsTo(event, work));
  if (stray) {
    throw new InvalidExecutionTransitionError(
      `"${stray.type}" does not belong to this ${work.type} call of step ${work.step}.`,
    );
  }
}

/** Gives events their ids and the next places in the execution's history. */
export function numberEvents(
  { id, lastSequence }: ExecutionRecord,
  drafts: readonly TimedEventDraft[],
): ExecutionEvent[] {
  return drafts.map((draft, index) => ({
    ...draft,
    id: randomUUID(),
    executionId: id,
    sequence: lastSequence + index + 1,
  }));
}

function assertNotEnded({ id, status }: ExecutionRecord): void {
  if (isTerminalStatus(status)) throw new ExecutionEndedError(id, status);
}

function belongsTo(event: AttemptEventDraft, work: AttemptWork): boolean {
  if (event.data.step !== work.step) return false;
  if (event.type === "agent.output.delta" || event.type === "agent.step.completed") {
    return work.type === "model";
  }
  return (
    work.type === "tool" &&
    event.data.toolCallId === work.toolCallId &&
    event.data.toolName === work.toolName
  );
}
