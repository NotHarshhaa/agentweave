import { judgeAgent } from "@agentweave/agent-core";
import type { AgentDefinition, Dataset } from "@agentweave/agent-core";
import { RunGroupRuntime } from "./run-group.js";

export interface NewEvaluation {
  dataset: Dataset;
  agent: AgentDefinition;
  agentVersion?: number;
  draft?: boolean;
  startedBy: string;
}

/** Runs datasets, which ask an agent many questions and check the answers. */
export class EvaluationRuntime extends RunGroupRuntime<NewEvaluation> {
  protected agentsOf({ agent, dataset: { judge } }: NewEvaluation): AgentDefinition[] {
    return [agent, ...(judge ? [judgeAgent(judge)] : [])];
  }
}
