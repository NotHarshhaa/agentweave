import { InvalidExecutionTransitionError } from "./errors.js";
import type { ExecutionEvent, ExecutionRecord, ExecutionStatus } from "./execution.js";

const transitions: Record<ExecutionStatus, readonly ExecutionStatus[]> = {
  queued: ["running", "failed", "cancelled"],
  running: ["waiting", "completed", "failed", "cancelled"],
  waiting: ["waiting", "running", "failed", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

export function isTerminalStatus(status: ExecutionStatus): boolean {
  return transitions[status].length === 0;
}

/**
 * Returns the execution as it stands after an event. Every store uses this, so an execution's
 * status always agrees with its event history.
 */
export function applyExecutionEvent(
  execution: ExecutionRecord,
  event: ExecutionEvent,
): ExecutionRecord {
  if (isTerminalStatus(execution.status)) {
    throw new InvalidExecutionTransitionError(
      `Execution "${execution.id}" is already ${execution.status} and cannot record "${event.type}".`,
    );
  }
  if (event.executionId !== execution.id || event.sequence !== execution.lastSequence + 1) {
    throw new InvalidExecutionTransitionError(
      `Expected event ${execution.lastSequence + 1} of execution "${execution.id}", got event ${event.sequence} of "${event.executionId}".`,
    );
  }

  const next = { ...execution, lastSequence: event.sequence };
  const at = new Date(event.timestamp);

  switch (event.type) {
    case "execution.started":
      return { ...next, status: transition(execution, "running"), startedAt: at };
    case "agent.completed":
      return {
        ...next,
        status: transition(execution, "completed"),
        output: event.data,
        completedAt: at,
      };
    case "agent.failed":
      return {
        ...next,
        status: transition(execution, "failed"),
        error: event.data.error,
        completedAt: at,
      };
    case "execution.cancelled":
      return { ...next, status: transition(execution, "cancelled"), completedAt: at };
    case "agent.step.started": {
      const { step, attempt = 1 } = event.data;
      return { ...next, currentStep: { step, attempt } };
    }
    case "tool.approval.requested":
      return {
        ...next,
        status: transition(execution, "waiting"),
        pendingApprovals: execution.pendingApprovals + 1,
      };
    case "tool.approval.resolved": {
      const pendingApprovals = execution.pendingApprovals - 1;
      return {
        ...next,
        status: transition(execution, pendingApprovals > 0 ? "waiting" : "running"),
        pendingApprovals,
      };
    }
    case "agent.step.completed": {
      const { usage } = event.data;
      return {
        ...next,
        usage: {
          inputTokens: execution.usage.inputTokens + usage.inputTokens,
          outputTokens: execution.usage.outputTokens + usage.outputTokens,
          totalTokens: execution.usage.totalTokens + usage.totalTokens,
        },
      };
    }
    default:
      return next;
  }
}

function transition(execution: ExecutionRecord, to: ExecutionStatus): ExecutionStatus {
  if (!transitions[execution.status].includes(to)) {
    throw new InvalidExecutionTransitionError(
      `Execution "${execution.id}" cannot go from ${execution.status} to ${to}.`,
    );
  }
  return to;
}
