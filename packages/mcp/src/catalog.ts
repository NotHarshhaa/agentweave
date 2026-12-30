import type { McpServerRecord } from "@agentweave/agent-core";
import { UnknownToolError } from "@agentweave/tool-registry";
import type { AgentTool, ToolRegistry, ToolSource } from "@agentweave/tool-registry";
import { z } from "zod";
import { callMcpTool } from "./client.js";

export interface ToolCatalogOptions {
  /** Tools written in code. */
  registry: ToolRegistry;
  servers: { list(): Promise<McpServerRecord[]> };
}

/**
 * All tools that agents can use: those written in code, and those of the MCP servers. What the
 * model is told about an MCP tool is what was stored when the server's tools were last read, so a
 * server cannot change that between runs.
 */
export class ToolCatalog implements ToolSource {
  readonly #registry: ToolRegistry;
  readonly #servers: ToolCatalogOptions["servers"];

  constructor({ registry, servers }: ToolCatalogOptions) {
    this.#registry = registry;
    this.#servers = servers;
  }

  async list(): Promise<AgentTool[]> {
    const own = this.#registry.list();
    const names = new Set(own.map(({ name }) => name));
    const remote = (await this.#servers.list()).flatMap(toAgentTools);
    return [...own, ...remote.filter(({ name }) => !names.has(name))];
  }

  async resolve(names: readonly string[]): Promise<AgentTool[]> {
    if (names.length === 0) return [];
    const tools = new Map((await this.list()).map((tool) => [tool.name, tool]));
    const missing = names.filter((name) => !tools.has(name));
    if (missing.length > 0) throw new UnknownToolError(missing);
    return names.map((name) => tools.get(name)!);
  }
}

function toAgentTools(server: McpServerRecord): AgentTool[] {
  return server.tools.map(({ name, remoteName, description, inputSchema }) => ({
    name,
    description,
    // The server checks the details itself.
    inputSchema: z.record(z.string(), z.unknown()),
    jsonSchema: inputSchema,
    // Nobody here has seen what it does, so a person decides unless the agent says otherwise.
    permission: "ask",
    execute: (input, { abortSignal }) =>
      callMcpTool(server, remoteName, input as Record<string, unknown>, abortSignal),
  }));
}
