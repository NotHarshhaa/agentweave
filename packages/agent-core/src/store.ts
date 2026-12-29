import type { AgentDefinition } from "./agent.js";
import type {
  Attempt,
  AttemptEventDraft,
  AttemptStart,
  AttemptWork,
  TerminalEventDraft,
} from "./attempts.js";
import type {
  ExecutionEvent,
  ExecutionInput,
  ExecutionRecord,
  ExecutionStatus,
  ToolInvocationRecord,
} from "./execution.js";
import type { JsonValue } from "./json.js";

export interface NewExecution {
  /** UUID chosen by the caller. */
  id: string;
  agent: AgentDefinition;
  input: ExecutionInput;
  metadata: Record<string, JsonValue>;
  /** Defaults to false. */
  durable?: boolean;
}

export interface ExecutionFilter {
  agentId?: string;
  status?: ExecutionStatus;
  /** Defaults to 50. */
  limit?: number;
}

export interface StalledExecution {
  id: string;
  status: ExecutionStatus;
}

/** Persists agent versions, executions and their event history. */
export interface ExecutionStore {
  /**
   * Records a queued execution. If the definition differs from the agent's latest version, it is
   * saved as a new one, so an execution always points at the exact definition it ran with.
   */
  createExecution(execution: NewExecution): Promise<ExecutionRecord>;

  /**
   * Appends events and updates the execution to match, atomically. Rejects events that are out of
   * sequence or that follow a terminal event.
   */
  appendEvents(executionId: string, events: readonly ExecutionEvent[]): Promise<ExecutionRecord>;

  /**
   * Records that a model or tool call begins, on behalf of a process that may be a replacement for
   * one that died. Also records the start of a queued execution. From then on, earlier attempts at
   * the same work can no longer add events.
   *
   * Rejects with `ExecutionEndedError` if the execution has ended, and with
   * `AttemptSupersededError` if it has moved on to a later step.
   */
  startAttempt(executionId: string, work: AttemptWork): Promise<AttemptStart>;

  /**
   * Appends an attempt's events and returns them as stored. The store chooses their sequence.
   * Rejects with `ExecutionEndedError` or `AttemptSupersededError` if the attempt must stop.
   *
   * If the outcome of a call is unknown, start a new attempt rather than calling this again, which
   * could record the same events twice.
   */
  appendToAttempt(
    attempt: Attempt,
    events: readonly AttemptEventDraft[],
  ): Promise<ExecutionEvent[]>;

  /** Ends the execution, or returns it unchanged if it has already ended. */
  finishExecution(executionId: string, outcome: TerminalEventDraft): Promise<ExecutionRecord>;

  getExecution(executionId: string): Promise<ExecutionRecord | null>;

  /** Newest first. */
  listExecutions(filter?: ExecutionFilter): Promise<ExecutionRecord[]>;

  /**
   * Durable executions that have not ended and have recorded nothing since the given time, longest
   * silent first. That can be normal, for example during a slow tool call.
   */
  listStalledExecutions(since: Date): Promise<StalledExecution[]>;

  /** In sequence order. Pass `afterSequence` to continue from the last event already seen. */
  listEvents(executionId: string, options?: { afterSequence?: number }): Promise<ExecutionEvent[]>;

  /** In the order the tools were called. */
  listToolInvocations(executionId: string): Promise<ToolInvocationRecord[]>;
}

export const DEFAULT_EXECUTION_LIMIT = 50;
