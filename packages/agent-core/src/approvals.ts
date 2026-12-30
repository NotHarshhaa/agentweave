import { randomUUID } from "node:crypto";
import { AttemptSupersededError, ExecutionEndedError } from "./errors.js";
import type { ExecutionEvent, ExecutionEventDraft, ExecutionRecord } from "./execution.js";
import type { JsonValue } from "./json.js";
import { isTerminalStatus } from "./lifecycle.js";

/** A tool call that waits for a person. */
export interface ApprovalCall {
  toolCallId: string;
  toolName: string;
  input: JsonValue;
}

export interface ApprovalDecision {
  approved: boolean;
  /** The model sees this when the call is rejected. */
  reason?: string;
  /** Who decided. */
  decidedBy?: string;
}

export const approvalStatuses = ["pending", "approved", "rejected", "expired"] as const;
/** "expired" means that the execution ended before anybody decided. */
export type ApprovalStatus = (typeof approvalStatuses)[number];

export interface ApprovalRecord extends ApprovalCall {
  id: string;
  executionId: string;
  step: number;
  status: ApprovalStatus;
  reason: string | null;
  decidedBy: string | null;
  requestedAt: Date;
  decidedAt: Date | null;
}

export interface ApprovalFilter {
  executionId?: string;
  status?: ApprovalStatus;
  /** Defaults to 50. */
  limit?: number;
}

/** Which events ask for the calls that nobody has asked for yet. Stores call this under a lock. */
export function planApprovals(
  execution: ExecutionRecord,
  step: number,
  calls: readonly ApprovalCall[],
  existing: readonly ApprovalRecord[],
): ExecutionEventDraft[] {
  if (isTerminalStatus(execution.status)) {
    throw new ExecutionEndedError(execution.id, execution.status);
  }
  if (execution.currentStep?.step !== step) throw new AttemptSupersededError(execution.id, step);
  return calls
    .filter((call) => !existing.some((approval) => approval.toolCallId === call.toolCallId))
    .map(({ toolCallId, toolName, input }) => ({
      type: "tool.approval.requested",
      data: { step, toolCallId, toolName, input, approvalId: randomUUID() },
    }));
}

/** The event that records a decision. */
export function approvalResolved(
  { id, step, toolCallId, toolName }: ApprovalRecord,
  decision: ApprovalDecision,
): ExecutionEventDraft {
  return {
    type: "tool.approval.resolved",
    data: { step, toolCallId, toolName, approvalId: id, ...decision },
  };
}

export function approvalFromEvent(
  event: Extract<ExecutionEvent, { type: "tool.approval.requested" }>,
): ApprovalRecord {
  const { approvalId, ...call } = event.data;
  return {
    id: approvalId,
    executionId: event.executionId,
    ...call,
    status: "pending",
    reason: null,
    decidedBy: null,
    requestedAt: new Date(event.timestamp),
    decidedAt: null,
  };
}

/** What a decision changes about its approval. */
export function decisionFields(
  event: Extract<ExecutionEvent, { type: "tool.approval.resolved" }>,
): Pick<ApprovalRecord, "status" | "reason" | "decidedBy" | "decidedAt"> {
  const { approved, reason = null, decidedBy = null } = event.data;
  return {
    status: approved ? "approved" : "rejected",
    reason,
    decidedBy,
    decidedAt: new Date(event.timestamp),
  };
}
