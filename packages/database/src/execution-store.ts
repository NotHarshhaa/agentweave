import {
  applyExecutionEvent,
  assertAttemptMayAppend,
  DEFAULT_EXECUTION_LIMIT,
  executionEventSchema,
  ExecutionNotFoundError,
  isTerminalStatus,
  numberEvents,
  planAttempt,
  toJsonValue,
} from "@agentweave/agent-core";
import type {
  AgentDefinition,
  Attempt,
  AttemptEventDraft,
  AttemptStart,
  AttemptWork,
  ExecutionEvent,
  ExecutionFilter,
  ExecutionRecord,
  ExecutionStore,
  NewExecution,
  StalledExecution,
  TerminalEventDraft,
  ToolInvocationRecord,
} from "@agentweave/agent-core";
import { and, asc, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type { Database } from "./client.js";
import { agents, agentVersions, executionEvents, executions, toolInvocations } from "./schema.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Stores executions in PostgreSQL. */
export class PostgresExecutionStore implements ExecutionStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  async createExecution({
    id,
    agent,
    input,
    metadata,
    durable = false,
  }: NewExecution): Promise<ExecutionRecord> {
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
          durable,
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
    return this.#withLock(executionId, (tx, record) =>
      append(
        tx,
        record,
        events.map((event) => storable(event)),
      ),
    );
  }

  async startAttempt(executionId: string, work: AttemptWork): Promise<AttemptStart> {
    const cleanWork = storable(work);
    return this.#withLock(executionId, async (tx, record) => {
      const invocation = await findInvocation(tx, executionId, cleanWork);
      const { start, events } = planAttempt(record, cleanWork, invocation);
      const timestamp = new Date().toISOString();
      await append(
        tx,
        record,
        numberEvents(
          record,
          events.map((event) => ({ ...event, timestamp })),
        ),
      );
      return start;
    });
  }

  async appendToAttempt(
    attempt: Attempt,
    drafts: readonly AttemptEventDraft[],
  ): Promise<ExecutionEvent[]> {
    const { executionId, work } = attempt;
    const cleanDrafts = drafts.map((draft) => storable(draft));
    return this.#withLock(executionId, async (tx, record) => {
      const invocation = await findInvocation(tx, executionId, work);
      assertAttemptMayAppend(record, attempt, invocation, cleanDrafts);
      const events = numberEvents(record, cleanDrafts);
      await append(tx, record, events);
      return events;
    });
  }

  async finishExecution(
    executionId: string,
    outcome: TerminalEventDraft,
  ): Promise<ExecutionRecord> {
    const cleanOutcome = storable(outcome);
    return this.#withLock(executionId, async (tx, record) => {
      if (isTerminalStatus(record.status)) return record;
      const timestamp = new Date().toISOString();
      return append(tx, record, numberEvents(record, [{ ...cleanOutcome, timestamp }]));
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

  async listStalledExecutions(since: Date): Promise<StalledExecution[]> {
    const lastNews = sql`coalesce(${executionEvents.timestamp}, ${executions.createdAt})`;
    return this.#db
      .select({ id: executions.id, status: executions.status })
      .from(executions)
      .leftJoin(
        executionEvents,
        and(
          eq(executionEvents.executionId, executions.id),
          eq(executionEvents.sequence, executions.lastSequence),
        ),
      )
      .where(
        and(
          eq(executions.durable, true),
          inArray(executions.status, ["queued", "running"]),
          lt(lastNews, sql`${since.toISOString()}::timestamptz`),
        ),
      )
      .orderBy(asc(lastNews));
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
    return rows.map(toToolInvocation);
  }

  /** Runs `change` while no other writer can touch the execution, and undoes it if it throws. */
  async #withLock<T>(
    executionId: string,
    change: (tx: Database, record: ExecutionRecord) => Promise<T>,
  ): Promise<T> {
    return this.#db.transaction(async (tx) => {
      const [row] = await selectExecutions(tx)
        .where(eq(executions.id, executionId))
        .for("update", { of: executions });
      if (!row) throw new ExecutionNotFoundError(executionId);
      return change(tx, toExecutionRecord(row));
    });
  }
}

/** Stores events and what follows from them. Must run under the execution's lock. */
async function append(
  tx: Database,
  execution: ExecutionRecord,
  events: readonly ExecutionEvent[],
): Promise<ExecutionRecord> {
  if (events.length === 0) return execution;
  const record = events.reduce(applyExecutionEvent, execution);

  await tx
    .insert(executionEvents)
    .values(events.map((event) => ({ ...event, timestamp: new Date(event.timestamp) })));
  for (const event of events) await applyToolEvent(tx, event);
  if (isTerminalStatus(record.status)) {
    await tx
      .update(toolInvocations)
      .set({ status: "interrupted", completedAt: record.completedAt })
      .where(
        and(eq(toolInvocations.executionId, record.id), eq(toolInvocations.status, "running")),
      );
  }

  const { status, output, error, usage, lastSequence, currentStep, startedAt, completedAt } =
    record;
  await tx
    .update(executions)
    .set({ status, output, error, usage, lastSequence, currentStep, startedAt, completedAt })
    .where(eq(executions.id, record.id));
  return record;
}

async function findInvocation(
  tx: Database,
  executionId: string,
  work: AttemptWork,
): Promise<ToolInvocationRecord | null> {
  if (work.type === "model") return null;
  const [row] = await tx.select().from(toolInvocations).where(isToolCall(executionId, work));
  return row ? toToolInvocation(row) : null;
}

function isToolCall(executionId: string, call: { step: number; toolCallId: string }) {
  return and(
    eq(toolInvocations.executionId, executionId),
    eq(toolInvocations.step, call.step),
    eq(toolInvocations.toolCallId, call.toolCallId),
  );
}

function toToolInvocation(row: typeof toolInvocations.$inferSelect): ToolInvocationRecord {
  const { id: _id, sequence: _sequence, ...invocation } = row;
  return invocation;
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
    const { attempt = 1, ...call } = event.data;
    if (attempt > 1) {
      await tx
        .update(toolInvocations)
        .set({ attempts: attempt })
        .where(isToolCall(executionId, call));
    } else {
      await tx
        .insert(toolInvocations)
        .values({ executionId, sequence, ...call, status: "running", startedAt: at });
    }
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
    .where(isToolCall(executionId, event.data));
}

/** Replaces the characters that PostgreSQL rejects in text and jsonb. */
function storable<T>(value: T): T {
  return toJsonValue(value) as T;
}
