import { createDefaultProviderRegistry } from "@agentweave/providers";
import { defineTool, ToolRegistry } from "@agentweave/tool-registry";
import type { ToolContext } from "@agentweave/tool-registry";
import { z } from "zod";

/**
 * Stand in for tools with a side effect, such as sending an email. They report to the test script,
 * which can kill this process before or after the effect.
 */
const inputSchema = z.object({ item: z.string() });

async function record({ item }: { item: string }, { idempotencyKey: key }: ToolContext) {
  await report("before", item, key);
  await report("effect", item, key);
  return { recorded: item };
}

async function report(phase: string, item: string, key: string): Promise<void> {
  const response = await fetch(`${process.env.HARNESS_URL}/tool`, {
    method: "POST",
    body: JSON.stringify({ phase, item, key, pid: String(process.pid) }),
  });
  if (!response.ok) throw new Error(`The test script answered ${response.status}.`);
  // Freezes the whole process, timers included, as a suspended machine would.
  const { freezeMs } = (await response.json()) as { freezeMs: number };
  if (freezeMs) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, freezeMs);
}

export const providers = createDefaultProviderRegistry();
export const tools = new ToolRegistry().register(
  defineTool({ name: "record", description: "Records an item.", inputSchema, execute: record }),
  defineTool({
    name: "record_retry",
    description: "Records an item. Safe to repeat.",
    inputSchema,
    onInterrupted: "retry",
    execute: record,
  }),
);
