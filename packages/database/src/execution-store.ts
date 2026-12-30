import {
  ApprovalClosedError,
  approvalFromEvent,
  ApprovalNotFoundError,
  approvalResolved,
  applyExecutionEvent,
  assertAttemptMayAppend,
  costOf,
  decisionFields,
  DEFAULT_PROJECT_ID,
  DEFAULT_EXECUTION_LIMIT,
  executionEventSchema,
  ExecutionNotFoundError,
  isTerminalStatus,
  numberEvents,
  planApprovals,
  planAttempt,
} from "@agentweave/agent-core";
import type {
  ApprovalCall,
  ApprovalDecision,
  ApprovalFilter,
  ApprovalRecord,
  Attempt,
  AttemptEventDraft,
  AttemptStart,
  AttemptWork,
  ExecutionEvent,
  ExecutionEventType,
  ExecutionFilter,
  ExecutionRecord,
  ExecutionStore,
  NewExecution,
  StalledExecution,
  TerminalEventDraft,
  ToolInvocationRecord,
} from "@agentweave/agent-core";
import { and, asc, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Database } from "./client.js";
import {
  agentVersions,
  approvals,
  executionEvents,
  executions,
  modelCalls,
  modelPrices,
  toolInvocations,
} from "./schema.js";
import { findAgentVersion, saveAgentVersion } from "./agent-versions.js";
import { storable } from "./storable.js";
import { isUuid } from "./uuid.js";

/**
 * Stores executions in PostgreSQL. With a project, it only sees the executions of that project.
 * Without one, it sees all, as the worker needs, and new ones go to the default project.
 */
export class PostgresExecutionStore implements ExecutionStore {
  readonly #db: Database;
  readonly #projectId: string | undefined;

  constructor(db: Database, projectId?: string) {
    this.#db = db;
    this.#projectId = projectId;
  }

  async createExecution({
    id,
    agent,
    agentVersion,
    input,
    metadata,
    durable = false,
    unattended = false,
  }: NewExecution): Promise<ExecutionRecord> {
    const projectId = this.#projectId ?? DEFAULT_PROJECT_ID;
    return this.#db.transaction(async (tx) => {
      const version =
        agentVersion === undefined
          ? await saveAgentVersion(tx, projectId, agent)
          : await findAgentVersion(tx, projectId, agent, agentVersion);
      const [execution] = await tx
        .insert(executions)
        .values({
          id,
          projectId,
          agentVersionId: version.id,
          status: "queued",
          input: storable(input),
          metadata: storable(metadata),
          durable,
          unattended,
          usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        })
        .returning();
      return toExecutionRecord({ execution: execution!, version, cost: null });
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

  async requestApprovals(
    executionId: string,
    step: number,
    calls: readonly ApprovalCall[],
  ): Promise<ApprovalRecord[]> {
    const cleanCalls = storable(calls);
    return this.#withLock(executionId, async (tx, record) => {
      const ofStep = () =>
        tx
          .select()
          .from(approvals)
          .where(and(eq(approvals.executionId, executionId), eq(approvals.step, step)));
      const drafts = planApprovals(record, step, cleanCalls, await ofStep());
      const timestamp = new Date().toISOString();
      await append(
        tx,
        record,
        numberEvents(
          record,
          drafts.map((draft) => ({ ...draft, timestamp })),
        ),
      );
      return ofStep();
    });
  }

  async decideApproval(approvalId: string, decision: ApprovalDecision): Promise<ApprovalRecord> {
    const cleanDecision = storable(decision);
    const found = await this.getApproval(approvalId);
    if (!found) throw new ApprovalNotFoundError(approvalId);
    return this.#withLock(found.executionId, async (tx, record) => {
      const current = () => tx.select().from(approvals).where(eq(approvals.id, approvalId));
      // Again, because somebody else may have decided before we had the lock.
      const [approval] = await current();
      if (!approval) throw new ApprovalNotFoundError(approvalId);
      if (approval.status !== "pending") throw new ApprovalClosedError(approvalId, approval.status);
      const timestamp = new Date().toISOString();
      const draft = { ...approvalResolved(approval, cleanDecision), timestamp };
      await append(tx, record, numberEvents(record, [draft]));
      const [decided] = await current();
      return decided!;
    });
  }

  async getApproval(approvalId: string): Promise<ApprovalRecord | null> {
    if (!isUuid(approvalId)) return null;
    const [row] = await this.#db
      .select()
      .from(approvals)
      .where(and(eq(approvals.id, approvalId), this.#isVisible(approvals.executionId)));
    return row ?? null;
  }

  async listApprovals({
    executionId,
    status,
    limit = DEFAULT_EXECUTION_LIMIT,
  }: ApprovalFilter = {}): Promise<ApprovalRecord[]> {
    if (executionId !== undefined && !isUuid(executionId)) return [];
    return this.#db
      .select()
      .from(approvals)
      .where(
        and(
          this.#isVisible(approvals.executionId),
          executionId === undefined ? undefined : eq(approvals.executionId, executionId),
          status === undefined ? undefined : eq(approvals.status, status),
        ),
      )
      .orderBy(asc(approvals.requestedAt))
      .limit(limit);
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
    if (!isUuid(executionId)) return null;
    const [row] = await selectExecutions(this.#db).where(this.#is(executionId));
    return row ? toExecutionRecord(row) : null;
  }

  async listExecutions({
    agentId,
    status,
    unattended,
    limit = DEFAULT_EXECUTION_LIMIT,
  }: ExecutionFilter = {}): Promise<ExecutionRecord[]> {
    const rows = await selectExecutions(this.#db)
      .where(
        and(
          this.#inProject(),
          agentId === undefined ? undefined : eq(agentVersions.agentId, agentId),
          status === undefined ? undefined : eq(executions.status, status),
          unattended === undefined ? undefined : eq(executions.unattended, unattended),
        ),
      )
      .orderBy(desc(executions.createdAt))
      .limit(limit);
    return rows.map(toExecutionRecord);
  }

  async listStalledExecutions(since: Date): Promise<StalledExecution[]> {
    const lastNews = sql`coalesce(${executionEvents.timestamp}, ${executions.createdAt})`;
    return this.#db
      .select({
        id: executions.id,
        status: executions.status,
        lastEvent: sql<ExecutionEventType | null>`${executionEvents.type}`,
      })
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
    if (!isUuid(executionId)) return [];
    const rows = await this.#db
      .select()
      .from(executionEvents)
      .where(
        and(
          eq(executionEvents.executionId, executionId),
          this.#isVisible(executionEvents.executionId),
          gt(executionEvents.sequence, afterSequence),
        ),
      )
      .orderBy(asc(executionEvents.sequence));
    return rows.map((row) =>
      executionEventSchema.parse({ ...row, timestamp: row.timestamp.toISOString() }),
    );
  }

  async listToolInvocations(executionId: string): Promise<ToolInvocationRecord[]> {
    if (!isUuid(executionId)) return [];
    const rows = await this.#db
      .select()
      .from(toolInvocations)
      .where(
        and(
          eq(toolInvocations.executionId, executionId),
          this.#isVisible(toolInvocations.executionId),
        ),
      )
      .orderBy(asc(toolInvocations.sequence));
    return rows.map(toToolInvocation);
  }

  #inProject() {
    return this.#projectId === undefined ? undefined : eq(executions.projectId, this.#projectId);
  }

  #is(executionId: string) {
    return and(eq(executions.id, executionId), this.#inProject());
  }

  /** For rows of other tables, which belong to the project of their execution. */
  #isVisible(executionId: AnyPgColumn) {
    if (this.#projectId === undefined) return undefined;
    return inArray(
      executionId,
      this.#db.select({ id: executions.id }).from(executions).where(this.#inProject()),
    );
  }

  /** Runs `change` while no other writer can touch the execution, and undoes it if it throws. */
  async #withLock<T>(
    executionId: string,
    change: (tx: Database, record: ExecutionRecord) => Promise<T>,
  ): Promise<T> {
    return this.#db.transaction(async (tx) => {
      const [row] = await selectExecutions(tx)
        .where(this.#is(executionId))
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
  let record = events.reduce(applyExecutionEvent, execution);

  await tx
    .insert(executionEvents)
    .values(events.map((event) => ({ ...event, timestamp: new Date(event.timestamp) })));
  for (const event of events) {
    await applyToolEvent(tx, event);
    await applyApprovalEvent(tx, event);
    const cost = await recordModelCall(tx, execution, event);
    if (cost !== null) record = { ...record, cost: (record.cost ?? 0) + cost };
  }
  if (isTerminalStatus(record.status)) {
    await tx
      .update(toolInvocations)
      .set({ status: "interrupted", completedAt: record.completedAt })
      .where(
        and(eq(toolInvocations.executionId, record.id), eq(toolInvocations.status, "running")),
      );
    await tx
      .update(approvals)
      .set({ status: "expired", decidedAt: record.completedAt })
      .where(and(eq(approvals.executionId, record.id), eq(approvals.status, "pending")));
  }

  const { status, output, error, usage, lastSequence, currentStep, pendingApprovals } = record;
  const { startedAt, completedAt } = record;
  await tx
    .update(executions)
    .set({
      status,
      output,
      error,
      usage,
      lastSequence,
      currentStep,
      pendingApprovals,
      startedAt,
      completedAt,
    })
    .where(eq(executions.id, record.id));
  return record;
}

/** Notes what an answer used and, if its model has a price, what it cost. */
async function recordModelCall(
  tx: Database,
  { id: executionId, projectId, agentId, agent }: ExecutionRecord,
  event: ExecutionEvent,
): Promise<number | null> {
  if (event.type !== "agent.step.completed") return null;
  const { provider, modelId } = agent.model;
  const { usage } = event.data;
  const [price] = await tx
    .select()
    .from(modelPrices)
    .where(and(eq(modelPrices.provider, provider), eq(modelPrices.modelId, modelId)));
  const cost = price ? costOf(usage, price) : null;
  await tx.insert(modelCalls).values({
    executionId,
    sequence: event.sequence,
    projectId,
    agentId,
    provider,
    modelId,
    inputTokens: Math.round(usage.inputTokens),
    outputTokens: Math.round(usage.outputTokens),
    cost,
    at: new Date(event.timestamp),
  });
  return cost;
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
    .select({
      execution: executions,
      version: agentVersions,
      cost: sql<
        number | null
      >`(select sum(${modelCalls.cost}) from ${modelCalls} where ${modelCalls.executionId} = ${executions.id})`,
    })
    .from(executions)
    .innerJoin(agentVersions, eq(executions.agentVersionId, agentVersions.id))
    .$dynamic();
}

function toExecutionRecord({
  execution,
  version,
  cost,
}: {
  execution: typeof executions.$inferSelect;
  version: typeof agentVersions.$inferSelect;
  cost: number | null;
}): ExecutionRecord {
  const { agentVersionId: _version, traceExportedAt: _exported, ...fields } = execution;
  return {
    ...fields,
    cost,
    agentId: version.agentId,
    agentVersion: version.version,
    agent: version.definition,
  };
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

async function applyApprovalEvent(tx: Database, event: ExecutionEvent): Promise<void> {
  if (event.type === "tool.approval.requested") {
    await tx.insert(approvals).values(approvalFromEvent(event));
  } else if (event.type === "tool.approval.resolved") {
    await tx
      .update(approvals)
      .set(decisionFields(event))
      .where(eq(approvals.id, event.data.approvalId));
  }
}
