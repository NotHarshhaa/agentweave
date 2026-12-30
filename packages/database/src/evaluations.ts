import { randomUUID } from "node:crypto";
import {
  DEFAULT_PROJECT_ID,
  countResults,
  gradeCase,
  isTerminalStatus,
  judgeAgent,
  planEvaluation,
} from "@agentweave/agent-core";
import type {
  AgentDefinition,
  Dataset,
  DatasetRecord,
  EvaluationCaseState,
  EvaluationExecution,
  EvaluationRunRecord,
  EvaluationRunStatus,
  EvaluationRunSummary,
  EvaluationStates,
} from "@agentweave/agent-core";
import { and, asc, desc, eq, getTableColumns, inArray, lt, sql } from "drizzle-orm";
import type { Database } from "./client.js";
import { PostgresExecutionStore } from "./execution-store.js";
import {
  datasets,
  evaluationExecutions,
  evaluationRuns,
  executions,
  toolInvocations,
} from "./schema.js";
import { storable } from "./storable.js";
import { isUuid } from "./uuid.js";
import type { WorkflowChanges } from "./workflows.js";

/** Stands for the agent's own answer where a check has its position. */
const AGENT = -1;

const { projectId: _projectId, ...datasetColumns } = getTableColumns(datasets);

/** The datasets of one project. */
export class DatasetStore {
  readonly #db: Database;
  readonly #projectId: string;

  constructor(db: Database, projectId: string) {
    this.#db = db;
    this.#projectId = projectId;
  }

  /** Returns null if the id is taken. */
  async create(definition: Dataset, createdBy: string): Promise<DatasetRecord | null> {
    const [created] = await this.#db
      .insert(datasets)
      .values({
        projectId: this.#projectId,
        id: definition.id,
        definition: storable(definition),
        createdBy,
      })
      .onConflictDoNothing()
      .returning(datasetColumns);
    return created ?? null;
  }

  async get(id: string): Promise<DatasetRecord | null> {
    const [found] = await this.#db.select(datasetColumns).from(datasets).where(this.#is(id));
    return found ?? null;
  }

  async list(): Promise<DatasetRecord[]> {
    return this.#db
      .select(datasetColumns)
      .from(datasets)
      .where(eq(datasets.projectId, this.#projectId))
      .orderBy(asc(datasets.createdAt));
  }

  /** Runs keep the cases that they started with. */
  async update(definition: Dataset): Promise<DatasetRecord | null> {
    const [updated] = await this.#db
      .update(datasets)
      .set({ definition: storable(definition), updatedAt: new Date() })
      .where(this.#is(definition.id))
      .returning(datasetColumns);
    return updated ?? null;
  }

  /** Its runs stay. */
  async delete(id: string): Promise<boolean> {
    const deleted = await this.#db
      .delete(datasets)
      .where(this.#is(id))
      .returning({ id: datasets.id });
    return deleted.length > 0;
  }

  #is(id: string) {
    return and(eq(datasets.projectId, this.#projectId), eq(datasets.id, id));
  }
}

export interface NewEvaluationRun {
  dataset: Dataset;
  agent: AgentDefinition;
  /** The stored version that `agent` is, if it is published. */
  agentVersion?: number;
  draft?: boolean;
  startedBy: string;
}

const nothing: WorkflowChanges = { started: [], wake: [] };

/**
 * Runs of datasets. As with workflows, each answer is an execution, and the database decides what
 * comes next, one process at a time.
 *
 * With a project, it only sees the runs of that project.
 */
export class EvaluationRunStore {
  readonly #db: Database;
  readonly #projectId: string | undefined;

  constructor(db: Database, projectId?: string) {
    this.#db = db;
    this.#projectId = projectId;
  }

  async create(run: NewEvaluationRun): Promise<WorkflowChanges & { id: string }> {
    const id = randomUUID();
    const { dataset, agent, agentVersion, draft = false, startedBy } = run;
    return this.#db.transaction(async (tx) => {
      await tx.insert(evaluationRuns).values({
        id,
        projectId: this.#projectId ?? DEFAULT_PROJECT_ID,
        datasetId: dataset.id,
        dataset: storable(dataset),
        agentId: agent.id,
        agent: storable(agent),
        agentVersion: agentVersion ?? null,
        draft,
        status: "running",
        counts: { total: dataset.cases.length, passed: 0, failed: 0, error: 0 },
        startedBy,
      });
      return { id, ...(await advance(tx, id)) };
    });
  }

  /** Starts the executions whose turn it is, or records that the run is over. Safe to repeat. */
  async advance(id: string): Promise<WorkflowChanges> {
    if (!isUuid(id)) return nothing;
    return this.#db.transaction((tx) => advance(tx, id));
  }

  /** Does the same for the run that the execution belongs to, if any. */
  async advanceAfter(executionId: string): Promise<WorkflowChanges> {
    const [found] = await this.#db
      .select({ runId: evaluationExecutions.runId })
      .from(evaluationExecutions)
      .where(eq(evaluationExecutions.executionId, executionId));
    return found ? this.advance(found.runId) : nothing;
  }

  /** Cancels the run and its executions, unless it has already ended. */
  async cancel(id: string): Promise<WorkflowChanges> {
    if (!isUuid(id)) return nothing;
    return this.#db.transaction(async (tx) => {
      const run = await lock(tx, id);
      if (run?.status !== "running" || !this.#sees(run)) return nothing;
      const store = new PostgresExecutionStore(tx);
      const wake: string[] = [];
      for (const { agent, judges } of (await readStates(tx, id)).values()) {
        for (const { executionId, status } of [...(agent ? [agent] : []), ...judges.values()]) {
          if (isTerminalStatus(status)) continue;
          await store.finishExecution(executionId, {
            type: "execution.cancelled",
            data: { reason: "The evaluation was cancelled" },
          });
          wake.push(executionId);
        }
      }
      await end(tx, run, "cancelled", await readStates(tx, id));
      return { started: [], wake };
    });
  }

  async get(id: string): Promise<EvaluationRunRecord | null> {
    if (!isUuid(id)) return null;
    const [run] = await this.#db.select().from(evaluationRuns).where(eq(evaluationRuns.id, id));
    if (!run || !this.#sees(run)) return null;
    const cases = grade(run.dataset, await readStates(this.#db, id));
    return { ...toSummary(run), dataset: run.dataset, counts: countResults(cases), cases };
  }

  /** Newest first. */
  async list({
    datasetId,
    limit = 50,
  }: { datasetId?: string | undefined; limit?: number } = {}): Promise<EvaluationRunSummary[]> {
    const runs = await this.#db
      .select()
      .from(evaluationRuns)
      .where(
        and(
          this.#inProject(),
          datasetId === undefined ? undefined : eq(evaluationRuns.datasetId, datasetId),
        ),
      )
      .orderBy(desc(evaluationRuns.createdAt))
      .limit(limit);
    return runs.map(toSummary);
  }

  /**
   * The latest run of the same dataset and agent before this one that says how good the agent was:
   * not of a draft, and not one in which cases gave no result, for example in an outage. Otherwise
   * a regression after such a run would go unnoticed.
   */
  async findBaseline(run: EvaluationRunSummary): Promise<EvaluationRunRecord | null> {
    const [found] = await this.#db
      .select({ id: evaluationRuns.id })
      .from(evaluationRuns)
      .where(
        and(
          this.#inProject(),
          eq(evaluationRuns.datasetId, run.datasetId),
          eq(evaluationRuns.agentId, run.agentId),
          eq(evaluationRuns.status, "completed"),
          eq(evaluationRuns.draft, false),
          sql`(${evaluationRuns.counts} ->> 'error')::int = 0`,
          lt(evaluationRuns.createdAt, run.createdAt),
        ),
      )
      .orderBy(desc(evaluationRuns.createdAt))
      .limit(1);
    return found ? this.get(found.id) : null;
  }

  /** Ids of the runs that have not ended, oldest first. */
  async listActive(): Promise<string[]> {
    const runs = await this.#db
      .select({ id: evaluationRuns.id })
      .from(evaluationRuns)
      .where(eq(evaluationRuns.status, "running"))
      .orderBy(asc(evaluationRuns.createdAt));
    return runs.map(({ id }) => id);
  }

  #inProject() {
    return this.#projectId === undefined
      ? undefined
      : eq(evaluationRuns.projectId, this.#projectId);
  }

  #sees(run: RunRow): boolean {
    return this.#projectId === undefined || run.projectId === this.#projectId;
  }
}

type RunRow = typeof evaluationRuns.$inferSelect;

/** Only one process at a time can move a run on. */
async function lock(tx: Database, id: string): Promise<RunRow | undefined> {
  const [run] = await tx
    .select()
    .from(evaluationRuns)
    .where(eq(evaluationRuns.id, id))
    .for("update");
  return run;
}

async function advance(tx: Database, id: string): Promise<WorkflowChanges> {
  const run = await lock(tx, id);
  if (run?.status !== "running") return nothing;
  const states = await readStates(tx, id);
  const { done, start } = planEvaluation(run.dataset, states);
  if (done) {
    await end(tx, run, "completed", states);
    return nothing;
  }

  const store = new PostgresExecutionStore(tx, run.projectId);
  const started: string[] = [];
  for (const { caseId, check, input } of start) {
    const executionId = randomUUID();
    const agent =
      check === null
        ? {
            agent: run.agent,
            ...(run.agentVersion !== null && { agentVersion: run.agentVersion }),
          }
        : { agent: judgeAgent(run.dataset.judge!) };
    await store.createExecution({
      id: executionId,
      ...agent,
      input,
      metadata: { source: "evaluation", evaluationRunId: id, evaluationCase: caseId },
      durable: true,
      unattended: true,
    });
    await tx
      .insert(evaluationExecutions)
      .values({ runId: id, caseId, check: check ?? AGENT, executionId });
    started.push(executionId);
  }
  return { started, wake: [] };
}

async function end(
  tx: Database,
  { id, dataset }: RunRow,
  status: EvaluationRunStatus,
  states: EvaluationStates,
): Promise<void> {
  await tx
    .update(evaluationRuns)
    .set({ status, counts: countResults(grade(dataset, states)), completedAt: new Date() })
    .where(eq(evaluationRuns.id, id));
}

const grade = ({ cases }: Dataset, states: EvaluationStates) =>
  cases.map((definition) => gradeCase(definition, states.get(definition.id)));

function toSummary({
  projectId: _project,
  dataset: _dataset,
  agent: _agent,
  ...run
}: RunRow): EvaluationRunSummary {
  return run;
}

/** What the executions of a run have done, by case. */
async function readStates(db: Database, runId: string): Promise<EvaluationStates> {
  const rows = await db
    .select({
      caseId: evaluationExecutions.caseId,
      check: evaluationExecutions.check,
      executionId: executions.id,
      status: executions.status,
      output: executions.output,
      error: executions.error,
      usage: executions.usage,
      startedAt: executions.startedAt,
      completedAt: executions.completedAt,
    })
    .from(evaluationExecutions)
    .innerJoin(executions, eq(executions.id, evaluationExecutions.executionId))
    .where(eq(evaluationExecutions.runId, runId));
  const ids = rows.map(({ executionId }) => executionId);
  const calls =
    ids.length > 0
      ? await db
          .select({ executionId: toolInvocations.executionId, name: toolInvocations.toolName })
          .from(toolInvocations)
          .where(inArray(toolInvocations.executionId, ids))
      : [];
  const tools = Map.groupBy(calls, ({ executionId }) => executionId);

  const states = new Map<
    string,
    EvaluationCaseState & { judges: Map<number, EvaluationExecution> }
  >();
  for (const { caseId, check, output, ...fields } of rows) {
    const execution: EvaluationExecution = {
      ...fields,
      output: output?.text ?? null,
      tools: (tools.get(fields.executionId) ?? []).map(({ name }) => name),
    };
    const state = states.get(caseId) ?? { judges: new Map<number, EvaluationExecution>() };
    if (check === AGENT) state.agent = execution;
    else state.judges.set(check, execution);
    states.set(caseId, state);
  }
  return states;
}
