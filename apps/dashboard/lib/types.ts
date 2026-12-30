import type {
  AgentDefinition,
  ApprovalStatus,
  ExecutionError,
  ExecutionInput,
  ExecutionLimits,
  ExecutionOutput,
  ExecutionStatus,
  JsonValue,
  ModelReference,
  TokenUsage,
  ToolPermission,
  UserRole,
  WorkflowDefinition,
  WorkflowRunStatus,
  WorkflowRunStepRecord,
} from "@agentweave/agent-core";

// What the HTTP API returns. Dates arrive as ISO strings.

export interface Agent {
  id: string;
  name: string;
  description?: string;
  model: ModelReference;
  tools: { name: string; description: string; permission: ToolPermission; available: boolean }[];
  limits: ExecutionLimits;
  /** Those from "code" cannot be edited in the dashboard. */
  source: "code" | "managed";
  published: boolean;
  publishedVersion: number | null;
  hasDraft: boolean;
}

export interface ManagedAgent {
  id: string;
  draft: AgentDefinition;
  published: { version: number; definition: AgentDefinition } | null;
  createdBy: string;
}

export interface AgentVersion {
  version: number;
  definition: AgentDefinition;
  createdAt: string;
}

export interface RunSummary {
  id: string;
  agentId: string;
  agentVersion: number;
  status: ExecutionStatus;
  input: ExecutionInput;
  error: ExecutionError | null;
  usage: TokenUsage;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface Run extends RunSummary {
  output: ExecutionOutput | null;
  metadata: Record<string, JsonValue>;
}

export interface Workflow {
  id: string;
  definition: WorkflowDefinition;
  createdBy: string;
}

export interface WorkflowRun {
  id: string;
  definition: WorkflowDefinition;
  input: ExecutionInput;
  status: WorkflowRunStatus;
  output: string | null;
  error: ExecutionError | null;
  startedBy: string;
  createdAt: string;
  completedAt: string | null;
  steps: WorkflowRunStepRecord[];
}

export interface Me {
  name: string;
  role: UserRole;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  disabledAt: string | null;
}

export interface Invite {
  id: string;
  role: UserRole;
  /** Set if the link is for a new password. */
  userId: string | null;
  createdBy: string;
  expiresAt: string;
}

export interface ApiKey {
  id: string;
  name: string;
  role: UserRole;
  createdAt: string;
  revokedAt: string | null;
}

export interface ToolSummary {
  name: string;
  description: string;
  permission: ToolPermission;
}

export interface McpServer {
  id: string;
  name: string;
  url: string;
  tokenVariable: string | null;
  tools: { name: string; description: string }[];
  syncedAt: string;
}

export interface Approval {
  id: string;
  executionId: string;
  toolName: string;
  input: JsonValue;
  status: ApprovalStatus;
  requestedAt: string;
}

export const runStatuses = [
  "queued",
  "running",
  "waiting",
  "completed",
  "failed",
  "cancelled",
] as const satisfies readonly ExecutionStatus[];

export function isActive(status: ExecutionStatus): boolean {
  return status === "queued" || status === "running" || status === "waiting";
}
