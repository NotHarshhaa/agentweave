import {
  approvalStatuses,
  evaluationRunStatuses,
  executionStatusSchema,
  userRoles,
  workflowRunStatuses,
} from "@agentweave/agent-core";
import type {
  AgentDefinition,
  Dataset,
  EvaluationCounts,
  ExecutionError,
  ExecutionInput,
  ExecutionOutput,
  ExecutionRecord,
  ExecutionStatus,
  JsonValue,
  McpToolRecord,
  MemoryInput,
  TokenUsage,
  WorkflowAgents,
  WorkflowDefinition,
} from "@agentweave/agent-core";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

const toolStatuses = ["running", "completed", "failed", "interrupted"] as const;

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

const oneOf = (name: string, column: AnyPgColumn, values: readonly string[]) =>
  check(name, sql`${column} in (${sql.raw(values.map((value) => `'${value}'`).join(", "))})`);

/** Without a fixed length, because every embedding model has its own. Needs pgvector. */
const vector = customType<{ data: number[]; driverData: string }>({
  dataType: () => "vector",
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (value) => JSON.parse(value) as number[],
});

export const agents = pgTable("agents", {
  /** The slug from the agent definition. */
  id: text().primaryKey(),
  createdAt: createdAt(),
});

/** Keys for the HTTP API. */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid().primaryKey(),
    name: text().notNull(),
    role: text({ enum: userRoles }).notNull().default("member"),
    keyHash: text().notNull().unique("api_keys_key_hash_key"),
    createdAt: createdAt(),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (table) => [oneOf("api_keys_role_check", table.role, userRoles)],
);

export const users = pgTable(
  "users",
  {
    id: uuid().primaryKey(),
    /** In lower case. */
    email: text().notNull().unique("users_email_key"),
    name: text().notNull(),
    role: text({ enum: userRoles }).notNull(),
    passwordHash: text().notNull(),
    createdAt: createdAt(),
    disabledAt: timestamp({ withTimezone: true }),
  },
  (table) => [oneOf("users_role_check", table.role, userRoles)],
);

export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [index("sessions_user_idx").on(table.userId)],
);

/** Links with which somebody can join, or set a new password. Each works once. */
export const invites = pgTable(
  "invites",
  {
    id: uuid().primaryKey(),
    tokenHash: text().notNull().unique("invites_token_hash_key"),
    role: text({ enum: userRoles }).notNull(),
    userId: uuid().references(() => users.id, { onDelete: "cascade" }),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
  },
  (table) => [oneOf("invites_role_check", table.role, userRoles)],
);

/** Servers whose tools agents can use. */
export const mcpServers = pgTable("mcp_servers", {
  id: text().primaryKey(),
  name: text().notNull(),
  url: text().notNull(),
  tokenVariable: text(),
  tools: jsonb().$type<McpToolRecord[]>().notNull(),
  createdAt: createdAt(),
  syncedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Rows are never updated: a changed definition becomes a new version. */
export const agentVersions = pgTable(
  "agent_versions",
  {
    id: uuid().primaryKey().defaultRandom(),
    agentId: text()
      .notNull()
      .references(() => agents.id),
    version: integer().notNull(),
    definition: jsonb().$type<AgentDefinition>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [unique("agent_versions_agent_version_key").on(table.agentId, table.version)],
);

/** Agents that people edit while the system runs. Those defined in code are not here. */
export const managedAgents = pgTable("managed_agents", {
  id: text()
    .primaryKey()
    .references(() => agents.id),
  draft: jsonb().$type<AgentDefinition>().notNull(),
  /** The version that runs outside the playground. */
  publishedVersion: integer(),
  createdBy: text().notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const executions = pgTable(
  "executions",
  {
    id: uuid().primaryKey(),
    agentVersionId: uuid()
      .notNull()
      .references(() => agentVersions.id),
    status: text().$type<ExecutionStatus>().notNull(),
    input: jsonb().$type<ExecutionInput>().notNull(),
    output: jsonb().$type<ExecutionOutput>(),
    error: jsonb().$type<ExecutionError>(),
    metadata: jsonb().$type<Record<string, JsonValue>>().notNull(),
    durable: boolean().notNull().default(false),
    unattended: boolean().notNull().default(false),
    usage: jsonb().$type<TokenUsage>().notNull(),
    lastSequence: integer().notNull().default(0),
    currentStep: jsonb().$type<ExecutionRecord["currentStep"]>(),
    pendingApprovals: integer().notNull().default(0),
    createdAt: createdAt(),
    startedAt: timestamp({ withTimezone: true }),
    completedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    oneOf("executions_status_check", table.status, executionStatusSchema.options),
    index("executions_agent_version_created_idx").on(table.agentVersionId, table.createdAt),
    index("executions_status_created_idx").on(table.status, table.createdAt),
    index("executions_created_idx").on(table.createdAt),
  ],
);

/** The append-only history that an execution's status and tool invocations are derived from. */
export const executionEvents = pgTable(
  "execution_events",
  {
    id: uuid().primaryKey(),
    executionId: uuid()
      .notNull()
      .references(() => executions.id, { onDelete: "cascade" }),
    sequence: integer().notNull(),
    type: text().notNull(),
    data: jsonb().notNull(),
    timestamp: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [
    unique("execution_events_execution_sequence_key").on(table.executionId, table.sequence),
  ],
);

/** Tool calls that a person has to decide about. */
export const approvals = pgTable(
  "approvals",
  {
    id: uuid().primaryKey(),
    executionId: uuid()
      .notNull()
      .references(() => executions.id, { onDelete: "cascade" }),
    step: integer().notNull(),
    toolCallId: text().notNull(),
    toolName: text().notNull(),
    input: jsonb().$type<JsonValue>(),
    status: text({ enum: approvalStatuses }).notNull(),
    reason: text(),
    decidedBy: text(),
    requestedAt: timestamp({ withTimezone: true }).notNull(),
    decidedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    oneOf("approvals_status_check", table.status, approvalStatuses),
    unique("approvals_call_key").on(table.executionId, table.step, table.toolCallId),
    index("approvals_status_requested_idx").on(table.status, table.requestedAt),
  ],
);

export const toolInvocations = pgTable(
  "tool_invocations",
  {
    id: uuid().primaryKey().defaultRandom(),
    executionId: uuid()
      .notNull()
      .references(() => executions.id, { onDelete: "cascade" }),
    /** Sequence of the event that started the call, which gives the order of calls. */
    sequence: integer().notNull(),
    step: integer().notNull(),
    toolCallId: text().notNull(),
    toolName: text().notNull(),
    status: text({ enum: toolStatuses }).notNull(),
    attempts: integer().notNull().default(1),
    input: jsonb().$type<JsonValue>(),
    output: jsonb().$type<JsonValue>(),
    error: jsonb().$type<ExecutionError>(),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    completedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    oneOf("tool_invocations_status_check", table.status, toolStatuses),
    // Some providers reuse tool call ids from one step to the next.
    unique("tool_invocations_call_key").on(table.executionId, table.step, table.toolCallId),
  ],
);

/** Several agents that work together. */
export const workflows = pgTable("workflows", {
  id: text().primaryKey(),
  definition: jsonb().$type<WorkflowDefinition>().notNull(),
  createdBy: text().notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const workflowRuns = pgTable(
  "workflow_runs",
  {
    id: uuid().primaryKey(),
    /** Not a reference, because runs outlive their workflow. */
    workflowId: text().notNull(),
    definition: jsonb().$type<WorkflowDefinition>().notNull(),
    agents: jsonb().$type<WorkflowAgents>().notNull(),
    input: jsonb().$type<ExecutionInput>().notNull(),
    status: text({ enum: workflowRunStatuses }).notNull(),
    output: text(),
    error: jsonb().$type<ExecutionError>(),
    startedBy: text().notNull(),
    createdAt: createdAt(),
    completedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    oneOf("workflow_runs_status_check", table.status, workflowRunStatuses),
    index("workflow_runs_workflow_created_idx").on(table.workflowId, table.createdAt),
    index("workflow_runs_status_created_idx").on(table.status, table.createdAt),
  ],
);

/** Which execution does which step. Steps that have not started have no row. */
export const workflowRunSteps = pgTable(
  "workflow_run_steps",
  {
    runId: uuid()
      .notNull()
      .references(() => workflowRuns.id, { onDelete: "cascade" }),
    stepId: text().notNull(),
    executionId: uuid()
      .notNull()
      .references(() => executions.id)
      .unique("workflow_run_steps_execution_key"),
  },
  (table) => [primaryKey({ columns: [table.runId, table.stepId] })],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid().primaryKey(),
    /** Not a reference, because agents that have never run are not in the table. */
    agentId: text().notNull(),
    title: text().notNull(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("conversations_updated_idx").on(table.updatedAt)],
);

/** Which execution answers which message. */
export const conversationTurns = pgTable(
  "conversation_turns",
  {
    conversationId: uuid()
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    executionId: uuid()
      .notNull()
      .references(() => executions.id)
      .unique("conversation_turns_execution_key"),
  },
  (table) => [primaryKey({ columns: [table.conversationId, table.position] })],
);

/** Collections of texts that agents can search by meaning. */
export const memories = pgTable("memories", {
  id: text().primaryKey(),
  name: text().notNull(),
  description: text().notNull(),
  embedding: jsonb().$type<MemoryInput["embedding"]>().notNull(),
  createdBy: text().notNull(),
  createdAt: createdAt(),
});

export const memoryEntries = pgTable(
  "memory_entries",
  {
    id: uuid().primaryKey(),
    memoryId: text()
      .notNull()
      .references(() => memories.id, { onDelete: "cascade" }),
    title: text().notNull(),
    text: text().notNull(),
    createdBy: text().notNull(),
    /** Not a reference, because entries outlive the execution that saved them. */
    executionId: uuid(),
    /** The same when an interrupted tool call saves the entry again. */
    saveKey: text().unique("memory_entries_save_key_key"),
    createdAt: createdAt(),
  },
  (table) => [index("memory_entries_memory_created_idx").on(table.memoryId, table.createdAt)],
);

/** The parts of an entry that are searched. */
export const memoryPassages = pgTable(
  "memory_passages",
  {
    entryId: uuid()
      .notNull()
      .references(() => memoryEntries.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    /** Again here, so that a search only reads the passages of its memory. */
    memoryId: text().notNull(),
    text: text().notNull(),
    embedding: vector().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.entryId, table.position] }),
    index("memory_passages_memory_idx").on(table.memoryId),
  ],
);

/** Questions for agents, with what must be true of the answers. */
export const datasets = pgTable("datasets", {
  id: text().primaryKey(),
  definition: jsonb().$type<Dataset>().notNull(),
  createdBy: text().notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const evaluationRuns = pgTable(
  "evaluation_runs",
  {
    id: uuid().primaryKey(),
    /** Not a reference, because runs outlive their dataset. */
    datasetId: text().notNull(),
    dataset: jsonb().$type<Dataset>().notNull(),
    agentId: text().notNull(),
    agent: jsonb().$type<AgentDefinition>().notNull(),
    agentVersion: integer(),
    draft: boolean().notNull().default(false),
    status: text({ enum: evaluationRunStatuses }).notNull(),
    counts: jsonb().$type<EvaluationCounts>().notNull(),
    startedBy: text().notNull(),
    createdAt: createdAt(),
    completedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    oneOf("evaluation_runs_status_check", table.status, evaluationRunStatuses),
    index("evaluation_runs_dataset_created_idx").on(table.datasetId, table.createdAt),
    index("evaluation_runs_status_created_idx").on(table.status, table.createdAt),
  ],
);

export const evaluationExecutions = pgTable(
  "evaluation_executions",
  {
    runId: uuid()
      .notNull()
      .references(() => evaluationRuns.id, { onDelete: "cascade" }),
    caseId: text().notNull(),
    /** Position of the check that it judges, or -1 if it is the agent's answer. */
    check: integer().notNull(),
    executionId: uuid()
      .notNull()
      .references(() => executions.id)
      .unique("evaluation_executions_execution_key"),
  },
  (table) => [primaryKey({ columns: [table.runId, table.caseId, table.check] })],
);
