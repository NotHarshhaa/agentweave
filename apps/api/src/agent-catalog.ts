import type { AgentDefinition, ManagedAgentRecord } from "@agentweave/agent-core";
import type { ManagedAgentStore } from "@agentweave/database";

export interface CatalogEntry {
  /** The published definition, or the draft of an agent that was never published. */
  definition: AgentDefinition;
  /** What a run needs, or null if the agent is not published. */
  runnable: { agent: AgentDefinition; agentVersion?: number } | null;
  /** Null for agents defined in code, which cannot be edited here. */
  managed: ManagedAgentRecord | null;
}

/** All agents: those defined in code, and those that people edit. */
export class AgentCatalog {
  readonly #code: ReadonlyMap<string, CatalogEntry>;
  readonly managed: Pick<
    ManagedAgentStore,
    "create" | "delete" | "get" | "list" | "listVersions" | "publish" | "updateDraft"
  >;

  constructor(code: readonly AgentDefinition[], managed: AgentCatalog["managed"]) {
    this.#code = new Map(
      code.map((agent) => [
        agent.id,
        { definition: agent, runnable: { agent }, managed: null } satisfies CatalogEntry,
      ]),
    );
    this.managed = managed;
  }

  isInCode(id: string): boolean {
    return this.#code.has(id);
  }

  async get(id: string): Promise<CatalogEntry | null> {
    // One added to the code later takes the place of an edited agent with the same id.
    const inCode = this.#code.get(id);
    if (inCode) return inCode;
    const record = await this.managed.get(id);
    return record && toEntry(record);
  }

  async list(): Promise<CatalogEntry[]> {
    const managed = await this.managed.list();
    const others = managed.filter(({ id }) => !this.#code.has(id)).map(toEntry);
    return [...this.#code.values(), ...others];
  }
}

function toEntry(managed: ManagedAgentRecord): CatalogEntry {
  const { draft, published } = managed;
  return {
    definition: published?.definition ?? draft,
    runnable: published && { agent: published.definition, agentVersion: published.version },
    managed,
  };
}
