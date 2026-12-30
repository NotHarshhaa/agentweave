import type { ExecutionStore, StalledExecution } from "@agentweave/agent-core";

/** The queue that hands executions to workers. See `connectWorkflow`. */
export interface RunQueue {
  /** Doing this again for the same execution must not start a second run. */
  startRun: (executionId: string) => Promise<void>;
  /** Makes a run that waits look again at what it waits for. Doing so for no reason is harmless. */
  wakeRun: (executionId: string) => Promise<void>;
  /** "missing" means that the queue knows nothing about the execution. */
  getRunState: (executionId: string) => Promise<"active" | "ended" | "missing">;
}

export interface ReconcilerOptions {
  store: ExecutionStore;
  queue: RunQueue;
  /** Moves on workflows and evaluations. See `RunGroupRuntime.advanceAll`. */
  advanceGroups?: () => Promise<void>;
  /** How often to look, and how long an execution must have been silent. Defaults to a minute. */
  intervalMs?: number;
  onError: (error: unknown) => void;
}

/**
 * Finds durable executions that the queue has lost track of, and starts them again or records that
 * they failed. Several workers may do this at the same time.
 */
export async function reconcile({
  store,
  queue,
  advanceGroups,
  intervalMs = 60_000,
  onError,
}: ReconcilerOptions): Promise<void> {
  const stalled = await store.listStalledExecutions(new Date(Date.now() - intervalMs));
  for (const execution of stalled) {
    try {
      await settle(store, queue, execution);
    } catch (error) {
      // One bad execution must not keep the others waiting.
      onError(error);
    }
  }
  // Last, because one of the executions above may have been a step.
  await advanceGroups?.();
}

async function settle(
  store: ExecutionStore,
  queue: RunQueue,
  { id, status, lastEvent }: StalledExecution,
): Promise<void> {
  // The application may have died before it started the run.
  if (status === "queued") await queue.startRun(id);

  const state = await queue.getRunState(id);
  if (state === "active") {
    // Somebody decided, but the run was not told. Otherwise the queue recovers active runs itself,
    // which can take longer than our interval.
    if (lastEvent === "tool.approval.resolved") await queue.wakeRun(id);
    return;
  }
  // A run that was only just accepted may not be visible yet.
  if (state === "missing" && status === "queued") return;
  // A run records how the execution ended before it ends itself, so this one never will. If it did
  // so just now, this changes nothing.
  await store.finishExecution(id, {
    type: "agent.failed",
    data: {
      error: {
        code: "durable_run_lost",
        message: "The run behind this execution ended or disappeared without recording an outcome.",
      },
    },
  });
}

/** Reconciles now and then at every interval, until the returned function is called. */
export function startReconciler(options: ReconcilerOptions): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const run = async () => {
    await reconcile(options).catch(options.onError);
    if (!stopped) timer = setTimeout(() => void run(), options.intervalMs ?? 60_000);
  };
  void run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
