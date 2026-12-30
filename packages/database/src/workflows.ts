import { randomUUID } from "node:crypto";
import { isTerminalStatus, planWorkflow } from "@agentweave/agent-core";
import type {
  ExecutionInput,
  WorkflowAgents,
  WorkflowDefinition,
  WorkflowRecord,
  WorkflowRunRecord,
  WorkflowRunStatus,
  WorkflowRunStepRecord,
} from "@agentweave/agent-core";
import { asc, desc, eq, inArray } from "drizzle-orm";
import type { Database } from "./client.js";
import { PostgresExecutionStore } from "./execution-store.js";
import { executions, workflowRuns, workflowRunSteps, workflows } from "./schema.js";
import { storable } from "./storable.js";
import { isUuid } from "./uuid.js";

/** Definitions of workflows. Runs keep their own copy, so changes only affect new ones. */
export class WorkflowStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Returns null if the id is taken. */
  async create(definition: WorkflowDefinition, createdBy: string): Promise<WorkflowRecord | null> {
    const [created] = await this.#db
      .insert(workflows)
      .values({ id: definition.id, definition: storable(definition), createdBy })
      .onConflictDoNothing()
      .returning();
    return created ?? null;
  }

  async get(id: string): Promise<WorkflowRecord | null> {
    const [workflow] = await this.#db.select().from(workflows).where(eq(workflows.id, id));
    return workflow ?? null;
  }

  async list(): Promise<WorkflowRecord[]> {
    return this.#db.select().from(workflows).orderBy(asc(workflows.id));
  }

  /** Returns null if there is no such workflow. */
  async update(definition: WorkflowDefinition): Promise<WorkflowRecord | null> {
    const [updated] = await this.#db
      .update(workflows)
      .set({ definition: storable(definition), updatedAt: new Date() })
      .where(eq(workflows.id, definition.id))
      .returning();
    return updated ?? null;
  }

  /** Its runs stay. */
  async delete(id: string): Promise<boolean> {
    const deleted = await this.#db
      .delete(workflows)
      .where(eq(workflows.id, id))
      .returning({ id: workflows.id });
    return deleted.length > 0;
  }
}

export interface NewWorkflowRun {
  definition: WorkflowDefinition;
  agents: WorkflowAgents;
  input: ExecutionInput;
  startedBy: string;
}

/** What the queue has to be told after a run has moved on. */
export interface WorkflowChanges {
  /** New executions, which are recorded but not started. */
  started: string[];
  /** Executions that were cancelled while they waited for a person. */
  wake: string[];
}

const nothing: WorkflowChanges = { started: [], wake: [] };

/**
 * Runs of workflows. Each step is an execution. The database decides what comes next, one process
 * at a time, so a step starts exactly once no matter how often or by whom a run is moved on.
 */
export class WorkflowRunStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Records a run and its first executions. */
  async create(run: NewWorkflowRun): Promise<WorkflowChanges & { id: string }> {
    const id = randomUUID();
    const { definition, agents, input, startedBy } = run;
    return this.#db.transaction(async (tx) => {
      await tx.insert(workflowRuns).values({
        id,
        workflowId: definition.id,
        definition: storable(definition),
        agents: storable(agents),
        input: storable(input),
        status: "running",
        startedBy,
      });
      return { id, ...(await advance(tx, id)) };
    });
  }

  /** Starts the steps whose turn it is, or records how the run ended. Safe to repeat. */
  async advance(id: string): Promise<WorkflowChanges> {
    if (!isUuid(id)) return nothing;
    return this.#db.transaction((tx) => advance(tx, id));
  }

  /** Does the same for the run that the execution belongs to, if any. */
  async advanceAfter(executionId: string): Promise<WorkflowChanges> {
    const [step] = await this.#db
      .select({ runId: workflowRunSteps.runId })
      .from(workflowRunSteps)
      .where(eq(workflowRunSteps.executionId, executionId));
    return step ? this.advance(step.runId) : nothing;
  }

  /** Cancels the run and its executions, unless it has already ended. */
  async cancel(id: string): Promise<WorkflowChanges> {
    if (!isUuid(id)) return nothing;
    return this.#db.transaction(async (tx) => {
      const run = await lock(tx, id);
      if (run?.status !== "running") return nothing;
      return end(tx, id, { status: "cancelled" });
    });
  }

  async get(id: string): Promise<WorkflowRunRecord | null> {
    if (!isUuid(id)) return null;
    const [run] = await this.#db.select().from(workflowRuns).where(eq(workflowRuns.id, id));
    return run ? (await this.#withSteps([run]))[0]! : null;
  }

  /** Newest first. */
  async list({
    workflowId,
    limit = 50,
  }: { workflowId?: string | undefined; limit?: number } = {}): Promise<WorkflowRunRecord[]> {
    const runs = await this.#db
      .select()
      .from(workflowRuns)
      .where(workflowId === undefined ? undefined : eq(workflowRuns.workflowId, workflowId))
      .orderBy(desc(workflowRuns.createdAt))
      .limit(limit);
    return this.#withSteps(runs);
  }

  /** Ids of the runs that have not ended, oldest first. */
  async listActive(): Promise<string[]> {
    const runs = await this.#db
      .select({ id: workflowRuns.id })
      .from(workflowRuns)
      .where(eq(workflowRuns.status, "running"))
      .orderBy(asc(workflowRuns.createdAt));
    return runs.map(({ id }) => id);
  }

  async #withSteps(runs: RunRow[]): Promise<WorkflowRunRecord[]> {
    const states = await readSteps(
      this.#db,
      runs.map(({ id }) => id),
    );
    return runs.map(({ workflowId: _workflowId, agents: _agents, ...run }) => ({
      ...run,
      steps: run.definition.steps.map(({ id, agent: agentId }) => {
        const state = states.get(run.id)?.get(id);
        if (state) return { id, agentId, ...state };
        const status = run.status === "running" ? "pending" : "skipped";
        return { id, agentId, executionId: null, status, output: null, error: null } as const;
      }),
    }));
  }
}

type RunRow = typeof workflowRuns.$inferSelect;
type StepState = Omit<WorkflowRunStepRecord, "id" | "agentId"> & { executionId: string };

/** Only one process at a time can move a run on. */
async function lock(tx: Database, id: string): Promise<RunRow | undefined> {
  const [run] = await tx.select().from(workflowRuns).where(eq(workflowRuns.id, id)).for("update");
  return run;
}

async function advance(tx: Database, id: string): Promise<WorkflowChanges> {
  const run = await lock(tx, id);
  if (run?.status !== "running") return nothing;
  const states = (await readSteps(tx, [id])).get(id) ?? new Map<string, StepState>();
  const plan = planWorkflow(run.definition, run.input, states);
  if (plan.type === "completed") {
    return end(tx, id, { status: "completed", output: storable(plan.output) });
  }
  if (plan.type === "failed") return end(tx, id, { status: "failed", error: plan.error });

  const store = new PostgresExecutionStore(tx);
  const started: string[] = [];
  for (const { stepId, prompt } of plan.start) {
    const executionId = randomUUID();
    await store.createExecution({
      id: executionId,
      ...run.agents[stepId]!,
      input: { prompt },
      metadata: { source: "workflow", workflowRunId: id, workflowStep: stepId },
      durable: true,
    });
    await tx.insert(workflowRunSteps).values({ runId: id, stepId, executionId });
    started.push(executionId);
  }
  return { started, wake: [] };
}

/** Records the outcome, and cancels the steps that are still at work. */
async function end(
  tx: Database,
  id: string,
  outcome: Pick<Partial<RunRow>, "output" | "error"> & { status: WorkflowRunStatus },
): Promise<WorkflowChanges> {
  await tx
    .update(workflowRuns)
    .set({ ...outcome, completedAt: new Date() })
    .where(eq(workflowRuns.id, id));
  const store = new PostgresExecutionStore(tx);
  const wake: string[] = [];
  for (const { executionId, status } of (await readSteps(tx, [id])).get(id)?.values() ?? []) {
    if (status === "pending" || status === "skipped" || isTerminalStatus(status)) continue;
    await store.finishExecution(executionId, {
      type: "execution.cancelled",
      data: {
        reason: `The workflow run was ${outcome.status === "failed" ? "stopped, because another step failed" : "cancelled"}`,
      },
    });
    wake.push(executionId);
  }
  return { started: [], wake };
}

/** What the started steps of each run have done, by run and step id. */
async function readSteps(db: Database, runIds: string[]) {
  const runs = new Map<string, Map<string, StepState>>();
  if (runIds.length === 0) return runs;
  const rows = await db
    .select({
      runId: workflowRunSteps.runId,
      stepId: workflowRunSteps.stepId,
      executionId: executions.id,
      status: executions.status,
      output: executions.output,
      error: executions.error,
    })
    .from(workflowRunSteps)
    .innerJoin(executions, eq(executions.id, workflowRunSteps.executionId))
    .where(inArray(workflowRunSteps.runId, runIds));
  for (const { runId, stepId, output, ...state } of rows) {
    const steps = runs.get(runId) ?? new Map<string, StepState>();
    runs.set(runId, steps.set(stepId, { ...state, output: output?.text ?? null }));
  }
  return runs;
}
