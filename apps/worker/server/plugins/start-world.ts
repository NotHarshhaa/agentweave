import {
  DurableSteps,
  EvaluationRuntime,
  startReconciler,
  WorkflowRuntime,
} from "@agentweave/agent-runtime";
import type { RunQueue } from "@agentweave/agent-runtime";
import { workflowQueue } from "@agentweave/agent-runtime/workflow";
import {
  BudgetStore,
  connectDatabase,
  EvaluationRunStore,
  McpServerStore,
  MemoryStore,
  PostgresExecutionStore,
  TraceQueue,
  WorkflowRunStore,
} from "@agentweave/database";
import { ToolCatalog } from "@agentweave/mcp";
import { MemoryLibrary, MemoryTools } from "@agentweave/memory";
import { otlpOptionsFrom, startTraceExport } from "@agentweave/observability";
import { createEmbedder } from "@agentweave/providers";
import { providers, tools as registry } from "@agentweave/registries";
import { definePlugin } from "nitro";
import { getWorld } from "workflow/runtime";
import { setWorkerServices } from "../../worker-services";

/**
 * Starts the queue worker, which also picks up the runs that a crash interrupted, and the
 * reconciler, which deals with executions that the queue does not know about.
 */
export default definePlugin(() => {
  const { db } = connectDatabase(process.env.DATABASE_URL!);
  const store = new PostgresExecutionStore(db);
  const embed = createEmbedder(providers);
  const sharedTools = new ToolCatalog({ registry, servers: new McpServerStore(db) });
  /** Every project has memories of its own. */
  const tools = (projectId: string) =>
    new MemoryTools({
      library: new MemoryLibrary({ store: new MemoryStore(db, projectId), embed }),
      others: sharedTools,
    });
  const queue = (async () => workflowQueue(await getWorld()))();
  // Reported below, where the worker stops.
  queue.catch(() => {});
  const lazyQueue: Pick<RunQueue, "startRun" | "wakeRun"> = {
    startRun: async (id) => (await queue).startRun(id),
    wakeRun: async (id) => (await queue).wakeRun(id),
  };
  const onError = (error: unknown) =>
    console.error("Could not go on with a workflow or an evaluation.", error);
  const groups = [
    new WorkflowRuntime({ runs: new WorkflowRunStore(db), queue: lazyQueue, onError }),
    new EvaluationRuntime({ runs: new EvaluationRunStore(db), queue: lazyQueue, onError }),
  ];
  setWorkerServices({
    steps: new DurableSteps({ store, providers, tools, budgets: new BudgetStore(db) }),
    advanceAfter: async (executionId) => {
      for (const group of groups) await group.advanceAfter(executionId);
    },
  });

  const collector = otlpOptionsFrom(process.env);
  if (collector) {
    startTraceExport({
      queue: new TraceQueue(db),
      collector,
      onError: (error) => console.error("Could not send traces. Trying again later.", error),
    });
  }

  void (async () => {
    const world = await getWorld();
    await world.start?.();
    startReconciler({
      store,
      queue: await queue,
      advanceGroups: async () => {
        for (const group of groups) await group.advanceAll();
      },
      intervalMs: Number(process.env.AGENTWEAVE_RECONCILE_SECONDS) * 1000,
      onError: (error) => console.error("Could not reconcile an execution.", error),
    });
  })().catch((error: unknown) => {
    // A server that looks healthy but runs nothing is worse than one that is down.
    console.error("The worker could not start.", error);
    process.exit(1);
  });
});
