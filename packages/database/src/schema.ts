import {
  approvalStatuses,
  budgetPeriods,
  evaluationRunStatuses,
  executionStatusSchema,
  userRoles,
  workflowRunStatuses,
} from "@agentweave/agent-core";
import type {
  AgentDefinition,
  AuditActor,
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
  bigint,
  boolean,
  check,
  customType,
  doublePrecision,
  foreignKey,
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

/** People who work together, and their projects. */
export const organizations = pgTable("organizations", {
  id: text().primaryKey(),
  name: text().notNull(),
  createdAt: createdAt(),
});

/** Every agent, run and other piece of data belongs to one of these. */
export const projects = pgTable(
  "projects",
  {
    id: text().primaryKey(),
    organizationId: text()
      .notNull()
      .references(() => organizations.id),
    name: text().notNull(),
    createdAt: createdAt(),
    archivedAt: timestamp({ withTimezone: true }),
  },
  (table) => [index("projects_organization_idx").on(table.organizationId)],
);

const projectId = () =>
  text()
    .notNull()
    .references(() => projects.id);

export const agents = pgTable(
  "agents",
  {
    projectId: projectId(),
    /** The slug from the agent definition. */
    id: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.id] })],
);

/** Keys for the HTTP API. */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid().primaryKey(),
    name: text().notNull(),
    role: text({ enum: userRoles }).notNull().default("member"),
    /** The only project that the key can use. Null for admins' keys, which can use all. */
    projectId: text().references(() => projects.id),
    keyHash: text().notNull().unique("api_keys_key_hash_key"),
    createdAt: createdAt(),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    oneOf("api_keys_role_check", table.role, userRoles),
    check("api_keys_project_check", sql`(${table.role} = 'admin') = (${table.projectId} is null)`),
  ],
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

export const organizationMembers = pgTable(
  "organization_members",
  {
    organizationId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text({ enum: userRoles }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.userId] }),
    oneOf("organization_members_role_check", table.role, userRoles),
    index("organization_members_user_idx").on(table.userId),
  ],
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
    organizationId: text().references(() => organizations.id, { onDelete: "cascade" }),
    organizationRole: text({ enum: userRoles }),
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
    projectId: text().notNull(),
    agentId: text().notNull(),
    version: integer().notNull(),
    definition: jsonb().$type<AgentDefinition>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    unique("agent_versions_agent_version_key").on(table.projectId, table.agentId, table.version),
    foreignKey({
      name: "agent_versions_agent_fk",
      columns: [table.projectId, table.agentId],
      foreignColumns: [agents.projectId, agents.id],
    }),
  ],
);

/** Agents that people edit while the system runs. Those defined in code are not here. */
export const managedAgents = pgTable(
  "managed_agents",
  {
    projectId: text().notNull(),
    id: text().notNull(),
    draft: jsonb().$type<AgentDefinition>().notNull(),
    /** The version that runs outside the playground. */
    publishedVersion: integer(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.id] }),
    foreignKey({
      name: "managed_agents_agent_fk",
      columns: [table.projectId, table.id],
      foreignColumns: [agents.projectId, agents.id],
    }),
  ],
);

export const executions = pgTable(
  "executions",
  {
    id: uuid().primaryKey(),
    projectId: projectId(),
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
    /** When its trace was sent to the OpenTelemetry collector. */
    traceExportedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    oneOf("executions_status_check", table.status, executionStatusSchema.options),
    index("executions_agent_version_created_idx").on(table.agentVersionId, table.createdAt),
    index("executions_status_created_idx").on(table.status, table.createdAt),
    index("executions_project_created_idx").on(table.projectId, table.createdAt),
    index("executions_trace_pending_idx")
      .on(table.completedAt)
      .where(sql`${table.traceExportedAt} is null`),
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

/** What each answer of a model used and cost. Costs and budgets are sums of these. */
export const modelCalls = pgTable(
  "model_calls",
  {
    executionId: uuid()
      .notNull()
      .references(() => executions.id, { onDelete: "cascade" }),
    /** Of the event with the answer. An interrupted step can have more than one, all paid for. */
    sequence: integer().notNull(),
    /** This and the agent again here, so that sums need no other table. */
    projectId: text().notNull(),
    agentId: text().notNull(),
    provider: text().notNull(),
    modelId: text().notNull(),
    inputTokens: integer().notNull(),
    outputTokens: integer().notNull(),
    /** In US dollars, at the price of that time. Null while the model has no price. */
    cost: doublePrecision(),
    at: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.executionId, table.sequence] }),
    index("model_calls_project_at_idx").on(table.projectId, table.at),
  ],
);

/** In US dollars per million tokens. */
export const modelPrices = pgTable(
  "model_prices",
  {
    provider: text().notNull(),
    modelId: text().notNull(),
    inputPerMillion: doublePrecision().notNull(),
    outputPerMillion: doublePrecision().notNull(),
    updatedBy: text().notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.provider, table.modelId] })],
);

/** The most that an organization, one of its projects or an agent may spend. */
export const budgets = pgTable(
  "budgets",
  {
    id: uuid().primaryKey(),
    organizationId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Null for the whole organization. */
    projectId: text().references(() => projects.id, { onDelete: "cascade" }),
    /** Null for all agents. Not a reference, because agents in code may not have run yet. */
    agentId: text(),
    period: text({ enum: budgetPeriods }).notNull(),
    limit: doublePrecision().notNull(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    oneOf("budgets_period_check", table.period, budgetPeriods),
    check("budgets_agent_check", sql`${table.agentId} is null or ${table.projectId} is not null`),
    unique("budgets_scope_key")
      .on(table.organizationId, table.projectId, table.agentId, table.period)
      .nullsNotDistinct(),
  ],
);

/** Who changed what. Rows are never updated, and have no references, so they outlive all else. */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    actor: jsonb().$type<AuditActor>().notNull(),
    action: text().notNull(),
    target: text(),
    organizationId: text(),
    projectId: text(),
    details: jsonb().$type<Record<string, JsonValue>>().notNull(),
  },
  (table) => [index("audit_events_organization_idx").on(table.organizationId, table.id)],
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
export const workflows = pgTable(
  "workflows",
  {
    projectId: projectId(),
    id: text().notNull(),
    definition: jsonb().$type<WorkflowDefinition>().notNull(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.id] })],
);

export const workflowRuns = pgTable(
  "workflow_runs",
  {
    id: uuid().primaryKey(),
    projectId: projectId(),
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
    index("workflow_runs_workflow_created_idx").on(
      table.projectId,
      table.workflowId,
      table.createdAt,
    ),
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
    projectId: projectId(),
    /** Not a reference, because agents that have never run are not in the table. */
    agentId: text().notNull(),
    title: text().notNull(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("conversations_project_updated_idx").on(table.projectId, table.updatedAt)],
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
export const memories = pgTable(
  "memories",
  {
    projectId: projectId(),
    id: text().notNull(),
    name: text().notNull(),
    description: text().notNull(),
    embedding: jsonb().$type<MemoryInput["embedding"]>().notNull(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.id] })],
);

export const memoryEntries = pgTable(
  "memory_entries",
  {
    id: uuid().primaryKey(),
    projectId: text().notNull(),
    memoryId: text().notNull(),
    title: text().notNull(),
    text: text().notNull(),
    createdBy: text().notNull(),
    /** Not a reference, because entries outlive the execution that saved them. */
    executionId: uuid(),
    /** The same when an interrupted tool call saves the entry again. */
    saveKey: text().unique("memory_entries_save_key_key"),
    createdAt: createdAt(),
  },
  (table) => [
    index("memory_entries_memory_created_idx").on(table.projectId, table.memoryId, table.createdAt),
    foreignKey({
      name: "memory_entries_memory_fk",
      columns: [table.projectId, table.memoryId],
      foreignColumns: [memories.projectId, memories.id],
    }).onDelete("cascade"),
  ],
);

/** The parts of an entry that are searched. */
export const memoryPassages = pgTable(
  "memory_passages",
  {
    entryId: uuid()
      .notNull()
      .references(() => memoryEntries.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    /** These two again here, so that a search only reads the passages of its memory. */
    projectId: text().notNull(),
    memoryId: text().notNull(),
    text: text().notNull(),
    embedding: vector().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.entryId, table.position] }),
    index("memory_passages_memory_idx").on(table.projectId, table.memoryId),
  ],
);

/** Questions for agents, with what must be true of the answers. */
export const datasets = pgTable(
  "datasets",
  {
    projectId: projectId(),
    id: text().notNull(),
    definition: jsonb().$type<Dataset>().notNull(),
    createdBy: text().notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.id] })],
);

export const evaluationRuns = pgTable(
  "evaluation_runs",
  {
    id: uuid().primaryKey(),
    projectId: projectId(),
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
    index("evaluation_runs_dataset_created_idx").on(
      table.projectId,
      table.datasetId,
      table.createdAt,
    ),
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
