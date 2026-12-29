import {
  applyExecutionEvent,
  DEFAULT_EXECUTION_LIMIT,
  executionEventSchema,
  ExecutionNotFoundError,
  isTerminalStatus,
  toJsonValue,
} from "@agentweave/agent-core";
import type {
  AgentDefinition,
  ExecutionEvent,
  ExecutionFilter,
  ExecutionRecord,
  ExecutionStore,
  NewExecution,
  ToolInvocationRecord,
} from "@agentweave/agent-core";
import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import type { Database } from "./client.js";
import { agents, agentVersions, executionEvents, executions, toolInvocations } from "./schema.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Stores executions in PostgreSQL. */
export class PostgresExecutionStore implements ExecutionStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  async createExecution({ id, agent, input, metadata }: NewExecution): Promise<ExecutionRecord> {
    return this.#db.transaction(async (tx) => {
      const version = await saveAgentVersion(tx, agent);
      const [execution] = await tx
        .insert(executions)
        .values({
          id,
          agentVersionId: version.id,
          status: "queued",
          input: storable(input),
          metadata: storable(metadata),
          usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        })
        .returning();
      return toExecutionRecord({ execution: execution!, version });
    });
  }

  async appendEvents(
    executionId: string,
    events: readonly ExecutionEvent[],
  ): Promise<ExecutionRecord> {
    return this.#db.transaction(async (tx) => {
      const [row] = await selectExecutions(tx)
        .where(eq(executions.id, executionId))
        // Makes concurrent writers to one execution take turns, so sequence checks hold.
        .for("update", { of: executions });
      if (!row) throw new ExecutionNotFoundError(executionId);

      const cleanEvents = events.map((event) => storable(event));
      const record = cleanEvents.reduce(applyExecutionEvent, toExecutionRecord(row));
      if (cleanEvents.length === 0) return record;

      await tx
        .insert(executionEvents)
        .values(cleanEvents.map((event) => ({ ...event, timestamp: new Date(event.timestamp) })));
      for (const event of cleanEvents) await applyToolEvent(tx, event);
      if (isTerminalStatus(record.status)) {
        await tx
          .update(toolInvocations)
          .set({ status: "interrupted", completedAt: record.completedAt })
          .where(
            and(
              eq(toolInvocations.executionId, executionId),
              eq(toolInvocations.status, "running"),
            ),
          );
      }

      const { status, output, error, usage, lastSequence, startedAt, completedAt } = record;
      await tx
        .update(executions)
        .set({ status, output, error, usage, lastSequence, startedAt, completedAt })
        .where(eq(executions.id, executionId));
      return record;
    });
  }

  async getExecution(executionId: string): Promise<ExecutionRecord | null> {
    if (!UUID.test(executionId)) return null;
    const [row] = await selectExecutions(this.#db).where(eq(executions.id, executionId));
    return row ? toExecutionRecord(row) : null;
  }

  async listExecutions({
    agentId,
    status,
    limit = DEFAULT_EXECUTION_LIMIT,
  }: ExecutionFilter = {}): Promise<ExecutionRecord[]> {
    const rows = await selectExecutions(this.#db)
      .where(
        and(
          agentId === undefined ? undefined : eq(agentVersions.agentId, agentId),
          status === undefined ? undefined : eq(executions.status, status),
        ),
      )
      .orderBy(desc(executions.createdAt))
      .limit(limit);
    return rows.map(toExecutionRecord);
  }

  async listEvents(
    executionId: string,
    { afterSequence = 0 }: { afterSequence?: number } = {},
  ): Promise<ExecutionEvent[]> {
    if (!UUID.test(executionId)) return [];
    const rows = await this.#db
      .select()
      .from(executionEvents)
      .where(
        and(
          eq(executionEvents.executionId, executionId),
          gt(executionEvents.sequence, afterSequence),
        ),
      )
      .orderBy(asc(executionEvents.sequence));
    return rows.map((row) =>
      executionEventSchema.parse({ ...row, timestamp: row.timestamp.toISOString() }),
    );
  }

  async listToolInvocations(executionId: string): Promise<ToolInvocationRecord[]> {
    if (!UUID.test(executionId)) return [];
    const rows = await this.#db
      .select()
      .from(toolInvocations)
      .where(eq(toolInvocations.executionId, executionId))
      .orderBy(asc(toolInvocations.sequence));
    return rows.map((row) => ({
      executionId: row.executionId,
      step: row.step,
      toolCallId: row.toolCallId,
      toolName: row.toolName,
      status: row.status,
      input: row.input,
      output: row.output,
      error: row.error,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
    }));
  }
}

function selectExecutions(db: Database) {
  return db
    .select({ execution: executions, version: agentVersions })
    .from(executions)
    .innerJoin(agentVersions, eq(executions.agentVersionId, agentVersions.id))
    .$dynamic();
}

function toExecutionRecord({
  execution,
  version,
}: {
  execution: typeof executions.$inferSelect;
  version: typeof agentVersions.$inferSelect;
}): ExecutionRecord {
  const { agentVersionId, ...fields } = execution;
  return {
    ...fields,
    agentId: version.agentId,
    agentVersion: version.version,
    agent: version.definition,
  };
}

/** Returns the agent's latest version, first adding one if the definition has changed. */
async function saveAgentVersion(tx: Database, agent: AgentDefinition) {
  const definition = storable(agent);
  await tx.insert(agents).values({ id: agent.id }).onConflictDoNothing();
  // Locks the agent so that concurrent executions cannot claim the same version number.
  await tx.select().from(agents).where(eq(agents.id, agent.id)).for("update");

  const [latest] = await tx
    .select({
      version: agentVersions,
      // jsonb equality ignores key order.
      unchanged: sql<boolean>`${agentVersions.definition} = ${JSON.stringify(definition)}::jsonb`,
    })
    .from(agentVersions)
    .where(eq(agentVersions.agentId, agent.id))
    .orderBy(desc(agentVersions.version))
    .limit(1);
  if (latest?.unchanged) return latest.version;

  const [created] = await tx
    .insert(agentVersions)
    .values({ agentId: agent.id, version: (latest?.version.version ?? 0) + 1, definition })
    .returning();
  return created!;
}

async function applyToolEvent(tx: Database, event: ExecutionEvent): Promise<void> {
  const { executionId, sequence } = event;
  const at = new Date(event.timestamp);

  if (event.type === "tool.call.started") {
    await tx
      .insert(toolInvocations)
      .values({ executionId, sequence, ...event.data, status: "running", startedAt: at });
    return;
  }
  if (event.type !== "tool.call.completed" && event.type !== "tool.call.failed") return;

  await tx
    .update(toolInvocations)
    .set(
      event.type === "tool.call.completed"
        ? { status: "completed", output: event.data.output, completedAt: at }
        : { status: "failed", error: event.data.error, completedAt: at },
    )
    .where(
      and(
        eq(toolInvocations.executionId, executionId),
        eq(toolInvocations.step, event.data.step),
        eq(toolInvocations.toolCallId, event.data.toolCallId),
      ),
    );
}

/** Replaces the characters that PostgreSQL rejects in text and jsonb. */
function storable<T>(value: T): T {
  return toJsonValue(value) as T;
}
