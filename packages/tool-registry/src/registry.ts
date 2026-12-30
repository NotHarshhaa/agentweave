import { AgentWeaveError } from "@agentweave/agent-core";
import type { AgentTool } from "./tool.js";

export class UnknownToolError extends AgentWeaveError {
  constructor(names: string[]) {
    super("unknown_tool", `These tools are not registered: ${names.join(", ")}.`);
  }
}

export class DuplicateToolError extends AgentWeaveError {
  constructor(name: string) {
    super("duplicate_tool", `A tool named "${name}" is already registered.`);
  }
}

/** Finds tools by name. The tools may come from a database or another service. */
export interface ToolSource {
  /** Returns the named tools in that order, or rejects with `UnknownToolError`. */
  resolve(names: readonly string[]): AgentTool[] | Promise<AgentTool[]>;
  list(): AgentTool[] | Promise<AgentTool[]>;
}

/** Holds the tools that agents may refer to by name. */
export class ToolRegistry implements ToolSource {
  readonly #tools = new Map<string, AgentTool>();

  /** Throws on a duplicate name, so one tool cannot silently replace another. */
  register(...tools: AgentTool[]): this {
    for (const tool of tools) {
      if (this.#tools.has(tool.name)) throw new DuplicateToolError(tool.name);
      this.#tools.set(tool.name, tool);
    }
    return this;
  }

  /** Returns the named tools. Throws if any is missing, rather than running an agent without it. */
  resolve(names: readonly string[]): AgentTool[] {
    const missing = names.filter((name) => !this.#tools.has(name));
    if (missing.length > 0) throw new UnknownToolError(missing);
    return names.map((name) => this.#tools.get(name)!);
  }

  list(): AgentTool[] {
    return [...this.#tools.values()];
  }
}
