import { executionStatusSchema } from "@agentweave/agent-core";
import type {
  AgentDefinition,
  ExecutionError,
  ExecutionInput,
  ExecutionOutput,
  ExecutionRecord,
  ExecutionStatus,
  JsonValue,
  TokenUsage,
} from "@agentweave/agent-core";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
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

export const agents = pgTable("agents", {
  /** The slug from the agent definition. */
  id: text().primaryKey(),
  createdAt: createdAt(),
});

/** Keys for the HTTP API. */
export const apiKeys = pgTable("api_keys", {
  id: uuid().primaryKey(),
  name: text().notNull(),
  keyHash: text().notNull().unique("api_keys_key_hash_key"),
  createdAt: createdAt(),
  revokedAt: timestamp({ withTimezone: true }),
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
    usage: jsonb().$type<TokenUsage>().notNull(),
    lastSequence: integer().notNull().default(0),
    currentStep: jsonb().$type<ExecutionRecord["currentStep"]>(),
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
