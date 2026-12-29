import { describe, expect, it } from "vitest";
import { defineAgent } from "../src/index.js";

const minimal = {
  id: "research-agent",
  name: "Research Agent",
  model: { provider: "google", modelId: "some-model" },
  instructions: "You are a research assistant.",
};

describe("defineAgent", () => {
  it("applies defaults", () => {
    expect(defineAgent(minimal)).toEqual({
      ...minimal,
      tools: [],
      execution: { maxSteps: 10, timeoutMs: 60_000 },
    });
  });

  it("fills in only the limits that are missing", () => {
    expect(defineAgent({ ...minimal, execution: { maxSteps: 3 } }).execution).toEqual({
      maxSteps: 3,
      timeoutMs: 60_000,
    });
  });

  it.each([
    ["an id that is not a slug", { id: "Research Agent" }],
    ["duplicate tools", { tools: ["search", "search"] }],
    ["an invalid tool name", { tools: ["web search"] }],
    ["zero steps", { execution: { maxSteps: 0 } }],
    ["unknown fields", { apiKey: "secret" }],
  ])("rejects %s", (_, override) => {
    expect(() => defineAgent({ ...minimal, ...override })).toThrow();
  });
});
