import type { AgentDefinition } from "./agent.js";

/** An agent that people edit while the system runs, rather than in code. */
export interface ManagedAgentRecord {
  id: string;
  /** What the editor shows. Only the playground runs it. */
  draft: AgentDefinition;
  /** What everyone else runs. Null until the agent is published for the first time. */
  published: { version: number; definition: AgentDefinition } | null;
  /** Who added the agent. */
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AgentVersionRecord {
  version: number;
  definition: AgentDefinition;
  createdAt: Date;
}
