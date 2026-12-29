import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  calculatorTool,
  defineTool,
  DuplicateToolError,
  ToolRegistry,
  UnknownToolError,
} from "../src/index.js";

const greet = defineTool({
  name: "greet",
  description: "Greets someone",
  inputSchema: z.object({ name: z.string() }),
  execute: ({ name }) => `Hello ${name}`,
});

describe("ToolRegistry", () => {
  it("resolves only the named tools", () => {
    const registry = new ToolRegistry().register(calculatorTool, greet);
    expect(registry.resolve(["greet"])).toEqual([greet]);
    expect(registry.list()).toEqual([calculatorTool, greet]);
  });

  it("reports every missing tool", () => {
    const registry = new ToolRegistry().register(greet);
    expect(() => registry.resolve(["a", "greet", "b"])).toThrow(UnknownToolError);
    expect(() => registry.resolve(["a", "greet", "b"])).toThrow("a, b");
  });

  it("refuses duplicate names", () => {
    expect(() => new ToolRegistry().register(greet, greet)).toThrow(DuplicateToolError);
  });
});

describe("defineTool", () => {
  it("rejects names that providers do not accept", () => {
    expect(() => defineTool({ ...greet, name: "say hello" })).toThrow("Tool names");
  });
});
