import { defineAgent } from "@agentweave/agent-core";
import { describe, expect, it } from "vitest";
import { emptyForm, toDefinition, toForm, toSlug } from "../lib/agent-form";

describe("agent form", () => {
  it("keeps everything about an agent", () => {
    const agent = defineAgent({
      id: "writer",
      name: "Writer",
      description: "Writes",
      model: { provider: "openai", modelId: "m", settings: { temperature: 0, maxOutputTokens: 9 } },
      instructions: "  Write.\n",
      tools: ["a", "b", "c"],
      permissions: { b: "ask", c: "allow" },
      execution: { maxSteps: 3, timeoutMs: 1500 },
    });
    expect(defineAgent(toDefinition(toForm(agent)))).toEqual(agent);
  });

  it("leaves out what is empty", () => {
    const values = { ...emptyForm("openai", "m"), id: "x", name: "X", instructions: "Hi" };
    const agent = defineAgent(toDefinition(values));
    expect(agent.model).toEqual({ provider: "openai", modelId: "m" });
    expect(agent).not.toHaveProperty("permissions");
    expect(agent).not.toHaveProperty("description");
  });

  it("suggests ids", () => {
    expect(toSlug(" Café Helper, v2! ")).toBe("cafe-helper-v2");
    expect(toSlug("!!!")).toBe("");
  });
});
