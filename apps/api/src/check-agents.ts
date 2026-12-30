import type { AgentDefinition } from "@agentweave/agent-core";
import { UnknownProviderError } from "@agentweave/providers";
import type { ModelProviderRegistry } from "@agentweave/providers";
import type { ToolRegistry } from "@agentweave/tool-registry";

/**
 * Finds mistakes in the agents when the server starts, rather than when someone calls them. Tools
 * of MCP servers and memories, such as "memory__faq__search", are only checked when a run starts:
 * they are in the database, and without the API nobody could add those that are missing.
 */
export function checkAgents(
  agents: readonly AgentDefinition[],
  providers: ModelProviderRegistry,
  tools: ToolRegistry,
): void {
  const ids = new Set<string>();
  for (const { id, model, tools: names } of agents) {
    if (ids.has(id)) throw new Error(`Two agents have the id "${id}".`);
    ids.add(id);
    const known = providers.list();
    if (!known.includes(model.provider)) throw new UnknownProviderError(model.provider, known);
    tools.resolve(names.filter((name) => !name.includes("__")));
  }
}
