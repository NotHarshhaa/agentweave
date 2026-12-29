import { defineAgent } from "@agentweave/agent-core";
import { defineTool } from "@agentweave/tool-registry";
import { z } from "zod";

/** A custom tool: a name, a description for the model, an input schema and a function. */
export const currentTimeTool = defineTool({
  name: "current_time",
  description: "Returns the current date and time in a time zone.",
  inputSchema: z.object({
    timeZone: z.string().describe('IANA time zone name, such as "Asia/Kolkata"'),
  }),
  onInterrupted: "retry",
  execute: ({ timeZone }) => ({
    timeZone,
    // Throws for unknown time zones. The model sees the error and can correct itself.
    time: new Date().toLocaleString("en-GB", { timeZone, dateStyle: "full", timeStyle: "long" }),
  }),
});

export const assistant = defineAgent({
  id: "simple-assistant",
  name: "Simple Assistant",
  description: "Answers questions about time and arithmetic",
  model: {
    provider: process.env.AGENTWEAVE_PROVIDER || "google",
    modelId: process.env.AGENTWEAVE_MODEL || "gemini-flash-latest",
  },
  instructions:
    "You are a concise assistant. Use the calculator for arithmetic and current_time for dates and times, rather than answering from memory.",
  tools: ["calculator", "current_time"],
  execution: { maxSteps: 8, timeoutMs: 60_000 },
});
