/** Base class for errors raised by AgentWeave itself, with a stable code for callers to match on. */
export class AgentWeaveError extends Error {
  constructor(
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ExecutionNotFoundError extends AgentWeaveError {
  constructor(executionId: string) {
    super("execution_not_found", `Execution "${executionId}" does not exist.`);
  }
}

export class InvalidExecutionTransitionError extends AgentWeaveError {
  constructor(message: string) {
    super("invalid_execution_transition", message);
  }
}
