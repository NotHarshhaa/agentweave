import type { AgentDefinition } from "./agent.js";
import type {
  ApprovalCall,
  ApprovalDecision,
  ApprovalFilter,
  ApprovalRecord,
} from "./approvals.js";
import type {
  Attempt,
  AttemptEventDraft,
  AttemptStart,
  AttemptWork,
  TerminalEventDraft,
} from "./attempts.js";
import type {
  ExecutionEvent,
  ExecutionEventType,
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
  /**
   * The stored version that `agent` is. Without it, the definition is compared with the latest
   * version only, so running an older one again would add a version.
   */
  agentVersion?: number;
  input: ExecutionInput;
  metadata: Record<string, JsonValue>;
  /** Defaults to false. */
  durable?: boolean;
  /** Refuses tool calls that need approval instead of waiting for a person. Defaults to false. */
  unattended?: boolean;
}

export interface ExecutionFilter {
  agentId?: string;
  status?: ExecutionStatus;
  /** Whether it is part of an evaluation or another run that nobody attends. */
  unattended?: boolean;
  /** Defaults to 50. */
  limit?: number;
}

export interface StalledExecution {
  id: string;
  status: ExecutionStatus;
  /** The last thing it recorded, or null if that was nothing. */
  lastEvent: ExecutionEventType | null;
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

  /**
   * Asks a person to approve tool calls of the current step. The execution is "waiting" until each
   * has a decision. Doing this again changes nothing, and returns the calls as they stand now.
   *
   * Rejects like `startAttempt`.
   */
  requestApprovals(
    executionId: string,
    step: number,
    calls: readonly ApprovalCall[],
  ): Promise<ApprovalRecord[]>;

  /**
   * Records a decision. Rejects with `ApprovalNotFoundError`, or with `ApprovalClosedError` if it
   * is no longer pending.
   */
  decideApproval(approvalId: string, decision: ApprovalDecision): Promise<ApprovalRecord>;

  getApproval(approvalId: string): Promise<ApprovalRecord | null>;

  /** Oldest first, because those have waited longest. */
  listApprovals(filter?: ApprovalFilter): Promise<ApprovalRecord[]>;

  /** Ends the execution, or returns it unchanged if it has already ended. */
  finishExecution(executionId: string, outcome: TerminalEventDraft): Promise<ExecutionRecord>;

  getExecution(executionId: string): Promise<ExecutionRecord | null>;

  /** Newest first. */
  listExecutions(filter?: ExecutionFilter): Promise<ExecutionRecord[]>;

  /**
   * Durable executions that have not ended, do not wait for a person, and have recorded nothing
   * since the given time, longest silent first. That can be normal, for example during a slow tool
   * call.
   */
  listStalledExecutions(since: Date): Promise<StalledExecution[]>;

  /** In sequence order. Pass `afterSequence` to continue from the last event already seen. */
  listEvents(executionId: string, options?: { afterSequence?: number }): Promise<ExecutionEvent[]>;

  /** In the order the tools were called. */
  listToolInvocations(executionId: string): Promise<ToolInvocationRecord[]>;
}

export const DEFAULT_EXECUTION_LIMIT = 50;
