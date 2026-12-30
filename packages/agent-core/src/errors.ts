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

export class ExecutionEndedError extends AgentWeaveError {
  constructor(executionId: string, status: string) {
    super("execution_ended", `Execution "${executionId}" is already ${status}.`);
  }
}

export class ApprovalNotFoundError extends AgentWeaveError {
  constructor(approvalId: string) {
    super("approval_not_found", `Approval "${approvalId}" does not exist.`);
  }
}

export class ApprovalClosedError extends AgentWeaveError {
  constructor(approvalId: string, status: string) {
    super("approval_closed", `Approval "${approvalId}" is already ${status}.`);
  }
}

/** Another process has taken over this work, so whoever sees this must stop. */
export class AttemptSupersededError extends AgentWeaveError {
  constructor(executionId: string, step: number) {
    super(
      "attempt_superseded",
      `This attempt at step ${step} of execution "${executionId}" has been replaced or is finished.`,
    );
  }
}
