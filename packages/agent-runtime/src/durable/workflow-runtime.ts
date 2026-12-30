import type {
  AgentDefinitionInput,
  ExecutionInput,
  WorkflowAgents,
  WorkflowDefinition,
} from "@agentweave/agent-core";
import type { RunQueue } from "./reconciler.js";

/** What has to happen in the queue after a workflow run has moved on in the database. */
interface Changes {
  started: string[];
  wake: string[];
}

/** Decides what a workflow run does next. `WorkflowRunStore` in packages/database does so. */
export interface WorkflowRuns {
  create(run: {
    definition: WorkflowDefinition;
    agents: WorkflowAgents;
    input: ExecutionInput;
    startedBy: string;
  }): Promise<Changes & { id: string }>;
  advance(id: string): Promise<Changes>;
  advanceAfter(executionId: string): Promise<Changes>;
  cancel(id: string): Promise<Changes>;
  listActive(): Promise<string[]>;
}

export interface WorkflowRuntimeOptions {
  runs: WorkflowRuns;
  queue: Pick<RunQueue, "startRun" | "wakeRun">;
  /** Rejects if an agent cannot run here. See `DurableRuntime.check`. */
  check?: (agent: AgentDefinitionInput) => Promise<unknown>;
  onError?: (error: unknown) => void;
}

/**
 * Runs workflows, in which several agents work together. What comes next is decided and recorded in
 * the database. Telling the queue may then fail, because the worker's reconciler starts executions
 * that the queue does not know about.
 */
export class WorkflowRuntime {
  readonly #runs: WorkflowRuns;
  readonly #queue: WorkflowRuntimeOptions["queue"];
  readonly #check: NonNullable<WorkflowRuntimeOptions["check"]>;
  readonly #onError: (error: unknown) => void;

  constructor({
    runs,
    queue,
    check = async () => {},
    onError = console.error,
  }: WorkflowRuntimeOptions) {
    this.#runs = runs;
    this.#queue = queue;
    this.#check = check;
    this.#onError = onError;
  }

  /** Starts a run without waiting for it, and returns its id. */
  async start(run: Parameters<WorkflowRuns["create"]>[0]): Promise<string> {
    for (const { agent } of Object.values(run.agents)) await this.#check(agent);
    const { id, ...changes } = await this.#runs.create(run);
    await this.#tellQueue(changes);
    return id;
  }

  async cancel(id: string): Promise<void> {
    await this.#tellQueue(await this.#runs.cancel(id));
  }

  /** Call this whenever an execution has ended, whether or not it belongs to a workflow. */
  async advanceAfter(executionId: string): Promise<void> {
    await this.#tellQueue(await this.#runs.advanceAfter(executionId));
  }

  /** Moves on all runs, in case nobody noticed that a step ended. */
  async advanceAll(): Promise<void> {
    for (const id of await this.#runs.listActive()) {
      try {
        await this.#tellQueue(await this.#runs.advance(id));
      } catch (error) {
        // One bad run must not keep the others waiting.
        this.#onError(error);
      }
    }
  }

  async #tellQueue({ started, wake }: Changes): Promise<void> {
    const work = [
      ...started.map((id) => this.#queue.startRun(id)),
      ...wake.map((id) => this.#queue.wakeRun(id)),
    ];
    for (const result of await Promise.allSettled(work)) {
      if (result.status === "rejected") this.#onError(result.reason);
    }
  }
}
