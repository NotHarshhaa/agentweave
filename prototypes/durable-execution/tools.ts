import { calculatorTool, defineTool, ToolRegistry } from "@agentweave/tool-registry";
import { z } from "zod";

/**
 * Stands in for a tool with a side effect, such as sending an email. It reports to the test script,
 * which can kill this process before or after the effect.
 */
const recordTool = defineTool({
  name: "record",
  description: "Records an item.",
  inputSchema: z.object({ item: z.string() }),
  execute: async ({ item }, { executionId, toolCallId }) => {
    // The same on every attempt, so a real service could use it to ignore repeats.
    const key = `${executionId}:${toolCallId}`;
    await report("before", item, key);
    await report("effect", item, key);
    return { recorded: item };
  },
});

async function report(phase: string, item: string, key: string): Promise<void> {
  const response = await fetch(`${process.env.HARNESS_URL}/tool`, {
    method: "POST",
    body: JSON.stringify({ phase, item, key, pid: String(process.pid) }),
  });
  if (!response.ok) throw new Error(`The test script answered ${response.status}.`);
}

export const tools = new ToolRegistry().register(calculatorTool, recordTool);
