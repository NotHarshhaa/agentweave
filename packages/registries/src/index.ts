import { defineAgent } from "@agentweave/agent-core";
import type { AgentDefinition } from "@agentweave/agent-core";
import { createDefaultProviderRegistry } from "@agentweave/providers";
import { calculatorTool, ToolRegistry } from "@agentweave/tool-registry";

/**
 * What this deployment can run. The API and the worker both use this file, so after changing it,
 * restart both.
 */
export const providers = createDefaultProviderRegistry();

export const tools = new ToolRegistry().register(calculatorTool);

/** Agents that are part of the code. They cannot be changed in the dashboard, unlike those built there. */
export const agents: AgentDefinition[] = [
  defineAgent({
    id: "assistant",
    name: "Assistant",
    description: "Answers questions, and uses a calculator for arithmetic",
    model: {
      provider: process.env.AGENTWEAVE_PROVIDER || "google",
      modelId: process.env.AGENTWEAVE_MODEL || "gemini-flash-latest",
    },
    instructions: "You are a concise assistant. Use the calculator for arithmetic.",
    tools: ["calculator"],
  }),
];
