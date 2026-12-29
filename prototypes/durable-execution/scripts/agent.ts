import type { AgentDefinitionInput } from "@agentweave/agent-core";

export const agent: AgentDefinitionInput = {
  id: "crash-test",
  name: "Crash test",
  model: { provider: "openai-compatible", modelId: "fake" },
  instructions: "Record the items.",
  tools: ["record"],
};
export const prompt = "Record one, two and three.";
