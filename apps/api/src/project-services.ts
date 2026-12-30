import { DurableRuntime, EvaluationRuntime, WorkflowRuntime } from "@agentweave/agent-runtime";
import type { RunQueue } from "@agentweave/agent-runtime";
import {
  BudgetStore,
  ConversationStore,
  DatasetStore,
  EvaluationRunStore,
  ManagedAgentStore,
  MemoryStore,
  PostgresExecutionStore,
  WorkflowRunStore,
  WorkflowStore,
} from "@agentweave/database";
import type { Database } from "@agentweave/database";
import { MemoryLibrary, MemoryTools } from "@agentweave/memory";
import type { MemoryLibraryOptions } from "@agentweave/memory";
import type { ModelProviderRegistry } from "@agentweave/providers";
import type { ToolSource } from "@agentweave/tool-registry";
import type { ProjectServices } from "./app.js";

export interface ProjectServicesOptions {
  db: Database;
  queue: Pick<RunQueue, "startRun" | "wakeRun">;
  providers: ModelProviderRegistry;
  embed: MemoryLibraryOptions["embed"];
  /** The tools that all projects have. Each adds those of its own memories. */
  tools: ToolSource;
}

/** The only place that gives stores to the API, so none can forget which project they are for. */
export function openProjectWith({ db, queue, providers, embed, tools }: ProjectServicesOptions) {
  return (projectId: string): ProjectServices => {
    const store = new PostgresExecutionStore(db, projectId);
    const memories = new MemoryStore(db, projectId);
    const library = new MemoryLibrary({ store: memories, embed });
    const allTools = new MemoryTools({ library, others: tools });
    const budgets = new BudgetStore(db);
    const runtime = new DurableRuntime({
      store,
      providers,
      tools: allTools,
      startRun: queue.startRun,
      wakeRun: queue.wakeRun,
      findExhaustedBudget: (agentId) => budgets.findExhausted(projectId, agentId),
    });
    const check: DurableRuntime["check"] = (agent) => runtime.check(agent);
    const workflowRuns = new WorkflowRunStore(db, projectId);
    const evaluationRuns = new EvaluationRunStore(db, projectId);
    return {
      managedAgents: new ManagedAgentStore(db, projectId),
      tools: allTools,
      memory: { store: memories, library, providers: providers.listEmbedding() },
      conversations: new ConversationStore(db, projectId),
      evaluations: {
        datasets: new DatasetStore(db, projectId),
        runs: evaluationRuns,
        runtime: new EvaluationRuntime({ runs: evaluationRuns, queue, check }),
      },
      workflows: {
        store: new WorkflowStore(db, projectId),
        runs: workflowRuns,
        runtime: new WorkflowRuntime({ runs: workflowRuns, queue, check }),
      },
      store,
      runtime,
    };
  };
}
