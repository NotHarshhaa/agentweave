import type {
  AgentDefinition,
  ApprovalStatus,
  AuditRecord,
  BudgetInput,
  Dataset as DatasetDefinition,
  EvaluationCaseResult,
  EvaluationCounts,
  EvaluationRunStatus,
  ExecutionError,
  ExecutionInput,
  ExecutionLimits,
  ExecutionOutput,
  ExecutionStatus,
  JsonValue,
  MemoryInput,
  ModelPrice,
  ModelReference,
  TokenUsage,
  ToolPermission,
  UsageReport,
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
  /** In US dollars, or null if the model has no price. */
  cost: number | null;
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

export interface ConversationSummary {
  id: string;
  agentId: string;
  title: string;
  createdBy: string;
  updatedAt: string;
}

export interface ConversationTurn {
  executionId: string;
  prompt: string;
  status: ExecutionStatus;
  output: string | null;
  error: ExecutionError | null;
}

export interface Conversation extends ConversationSummary {
  turns: ConversationTurn[];
}

export interface Memory extends MemoryInput {
  entryCount: number;
}

export interface MemoryDetails extends Memory {
  entries: {
    id: string;
    title: string;
    text: string;
    createdBy: string;
    executionId: string | null;
    createdAt: string;
  }[];
}

export interface DatasetSummary {
  id: string;
  name: string;
  description?: string;
  caseCount: number;
}

export interface Dataset {
  id: string;
  definition: DatasetDefinition;
}

export interface EvaluationRunSummary {
  id: string;
  datasetId: string;
  agentId: string;
  /** Null for a draft and for agents defined in code. */
  agentVersion: number | null;
  draft: boolean;
  status: EvaluationRunStatus;
  counts: EvaluationCounts;
  startedBy: string;
  createdAt: string;
}

export interface EvaluationRun extends EvaluationRunSummary {
  dataset: DatasetDefinition;
  cases: EvaluationCaseResult[];
}

/** An organization that the user belongs to, with the projects in it. */
export interface Membership {
  id: string;
  name: string;
  role: UserRole;
  projects: { id: string; name: string }[];
}

export interface Me {
  name: string;
  role: UserRole;
  organizations: Membership[];
}

export const canManageSomething = (me: Me) => me.organizations.some(({ role }) => role === "admin");

export interface Organization {
  id: string;
  name: string;
  projects: { id: string; name: string; archivedAt: string | null }[];
  members: { userId: string; name: string; email: string; role: UserRole }[];
}

export interface Budget extends BudgetInput {
  id: string;
  spent: number;
}

export interface Usage extends UsageReport {
  /** Only for a project: the budgets that limit it. */
  budgets?: Budget[];
}

export interface Prices {
  prices: (ModelPrice & { updatedBy: string; updatedAt: string })[];
  missing: { provider: string; modelId: string; calls: number }[];
}

export type AuditEvent = Omit<AuditRecord, "at"> & { at: string };

export interface TraceSpan {
  id: string;
  parentId: string | null;
  name: string;
  kind: "run" | "model" | "tool" | "approval";
  startedAt: string;
  endedAt: string | null;
  error: string | null;
  attributes: Record<string, string | number | boolean | string[]>;
}

export interface Trace {
  id: string;
  spans: TraceSpan[];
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
  organizationRole: UserRole | null;
  createdBy: string;
  expiresAt: string;
}

export interface ApiKey {
  id: string;
  name: string;
  role: UserRole;
  /** Null for admins' keys, which can use all projects. */
  projectId: string | null;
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
