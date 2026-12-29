import type { AgentDefinition } from "./agent.js";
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
}

export interface ExecutionFilter {
  agentId?: string;
  status?: ExecutionStatus;
  /** Defaults to 50. */
  limit?: number;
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

  getExecution(executionId: string): Promise<ExecutionRecord | null>;

  /** Newest first. */
  listExecutions(filter?: ExecutionFilter): Promise<ExecutionRecord[]>;

  /** In sequence order. Pass `afterSequence` to continue from the last event already seen. */
  listEvents(executionId: string, options?: { afterSequence?: number }): Promise<ExecutionEvent[]>;

  /** In the order the tools were called. */
  listToolInvocations(executionId: string): Promise<ToolInvocationRecord[]>;
}

export const DEFAULT_EXECUTION_LIMIT = 50;
