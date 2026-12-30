import type {
  AgentDefinition,
  ExecutionInput,
  WorkflowAgents,
  WorkflowDefinition,
} from "@agentweave/agent-core";
import { RunGroupRuntime } from "./run-group.js";
import type { RunGroupOptions } from "./run-group.js";

export interface NewWorkflow {
  definition: WorkflowDefinition;
  agents: WorkflowAgents;
  input: ExecutionInput;
  startedBy: string;
}

export type WorkflowRuntimeOptions = RunGroupOptions<NewWorkflow>;

/** Runs workflows, in which several agents work together. */
export class WorkflowRuntime extends RunGroupRuntime<NewWorkflow> {
  protected agentsOf({ agents }: NewWorkflow): AgentDefinition[] {
    return Object.values(agents).map(({ agent }) => agent);
  }
}
