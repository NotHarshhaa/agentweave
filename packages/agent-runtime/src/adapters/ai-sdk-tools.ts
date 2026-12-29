import { toJsonValue } from "@agentweave/agent-core";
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
        execute: async (input, { toolCallId, abortSignal }) =>
          toJsonValue(await tool.execute(input, { executionId, toolCallId, abortSignal })),
      }),
    ]),
  );
}
