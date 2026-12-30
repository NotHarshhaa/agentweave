import type {
  AgentDefinitionInput,
  ExecutionEvent,
  ExecutionInput,
  ExecutionRecord,
  JsonValue,
} from "@agentweave/agent-core";

export interface AgentExecutionRequest {
  agent: AgentDefinitionInput;
  /** The stored version that `agent` is, if it may not be the latest one. */
  agentVersion?: number;
  input: ExecutionInput;
  /** Stored with the execution, for example to record where the request came from. */
  metadata?: Record<string, JsonValue>;
  /** Cancels the execution when aborted. */
  abortSignal?: AbortSignal;
}

export interface AgentExecutionStream {
  executionId: string;
  /**
   * The execution's events, each delivered after it has been stored. Can be read once. The
   * execution carries on even if nobody reads them.
   */
  events: AsyncIterable<ExecutionEvent>;
  /**
   * Resolves when the execution ends, whether it completed, failed or was cancelled: check
   * `status`. Rejects only if the outcome could not be stored.
   */
  result: Promise<ExecutionRecord>;
}

/**
 * Runs agents. Applications depend on this interface rather than on the AI SDK.
 *
 * `execute` and `stream` reject without recording an execution if the request itself is invalid:
 * a malformed definition, an unknown tool, or a model provider that is not configured.
 */
export interface AgentRuntime {
  execute(request: AgentExecutionRequest): Promise<ExecutionRecord>;
  stream(request: AgentExecutionRequest): Promise<AgentExecutionStream>;
  /** Cancels an execution started by this runtime instance, and waits until that is stored. */
  cancel(executionId: string, reason?: string): Promise<void>;
}
