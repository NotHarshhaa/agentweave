import { toJsonValue } from "@agentweave/agent-core";
import { toolIdempotencyKey } from "@agentweave/tool-registry";
import type { AgentTool } from "@agentweave/tool-registry";
import { dynamicTool } from "ai";
import type { ToolSet } from "ai";

/** Converts AgentWeave tools to AI SDK tools for one execution. */
export function toAiSdkTools(tools: readonly AgentTool[], executionId: string): ToolSet {
  return Object.fromEntries(
    tools.map((tool) => [
      tool.name,
      dynamicTool({
        description: tool.description,
        inputSchema: tool.inputSchema,
        // A result that is not JSON fails here, as a tool error the model can see.
        execute: async (input, { toolCallId, abortSignal, messages }) => {
          // Every earlier step added one reply to the messages.
          const step = messages.filter(({ role }) => role === "assistant").length + 1;
          const idempotencyKey = toolIdempotencyKey(executionId, step, toolCallId);
          const context = { executionId, toolCallId, idempotencyKey, abortSignal };
          return toJsonValue(await tool.execute(input, context));
        },
      }),
    ]),
  );
}
