import type { AgentDefinitionInput } from "@agentweave/agent-core";
import type { RunQueue } from "./reconciler.js";

/** What has to happen in the queue after a group has moved on in the database. */
export interface GroupChanges {
  started: string[];
  wake: string[];
}

/**
 * Decides which executions of a group come next, and records them. A group is a workflow run or an
 * evaluation. The stores in packages/database do so.
 */
export interface RunGroups<New> {
  create(run: New): Promise<GroupChanges & { id: string }>;
  advance(id: string): Promise<GroupChanges>;
  advanceAfter(executionId: string): Promise<GroupChanges>;
  cancel(id: string): Promise<GroupChanges>;
  listActive(): Promise<string[]>;
}

export interface RunGroupOptions<New> {
  runs: RunGroups<New>;
  queue: Pick<RunQueue, "startRun" | "wakeRun">;
  /** Rejects if an agent cannot run here. See `DurableRuntime.check`. */
  check?: (agent: AgentDefinitionInput) => Promise<unknown>;
  onError?: (error: unknown) => void;
}

/**
 * Runs executions that belong together. What comes next is decided and recorded in the database.
 * Telling the queue may then fail, because the worker's reconciler starts executions that the queue
 * does not know about.
 */
export abstract class RunGroupRuntime<New> {
  readonly #runs: RunGroups<New>;
  readonly #queue: RunGroupOptions<New>["queue"];
  readonly #check: NonNullable<RunGroupOptions<New>["check"]>;
  readonly #onError: (error: unknown) => void;

  constructor({
    runs,
    queue,
    check = async () => {},
    onError = console.error,
  }: RunGroupOptions<New>) {
    this.#runs = runs;
    this.#queue = queue;
    this.#check = check;
    this.#onError = onError;
  }

  protected abstract agentsOf(run: New): AgentDefinitionInput[];

  /** Starts a run without waiting for it, and returns its id. */
  async start(run: New): Promise<string> {
    for (const agent of this.agentsOf(run)) await this.#check(agent);
    const { id, ...changes } = await this.#runs.create(run);
    await this.#tellQueue(changes);
    return id;
  }

  async cancel(id: string): Promise<void> {
    await this.#tellQueue(await this.#runs.cancel(id));
  }

  /** Call this whenever an execution has ended, whether or not it belongs to such a run. */
  async advanceAfter(executionId: string): Promise<void> {
    await this.#tellQueue(await this.#runs.advanceAfter(executionId));
  }

  /** Moves on all runs, in case nobody noticed that an execution ended. */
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

  async #tellQueue({ started, wake }: GroupChanges): Promise<void> {
    const work = [
      ...started.map((id) => this.#queue.startRun(id)),
      ...wake.map((id) => this.#queue.wakeRun(id)),
    ];
    for (const result of await Promise.allSettled(work)) {
      if (result.status === "rejected") this.#onError(result.reason);
    }
  }
}
