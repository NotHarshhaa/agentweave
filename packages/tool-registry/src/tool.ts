import { toolNameSchema } from "@agentweave/agent-core";
import type { z } from "zod";

export interface ToolContext {
  executionId: string;
  toolCallId: string;
  /** Aborted when the execution is cancelled or times out. Pass it on to any I/O. */
  abortSignal: AbortSignal | undefined;
}

export interface AgentTool<Input = unknown> {
  name: string;
  /** Tells the model what the tool does and when to use it. */
  description: string;
  /** Validates the model's input before `execute` runs. */
  inputSchema: z.ZodType<Input>;
  /**
   * Returns a JSON-serializable result. If it throws, the model sees the error message and can
   * react to it, so keep secrets out of error messages.
   */
  execute(input: Input, context: ToolContext): unknown;
}

/** Defines a tool, inferring the type of `execute`'s input from the schema. */
export function defineTool<Schema extends z.ZodType>(
  tool: Omit<AgentTool<z.output<Schema>>, "inputSchema"> & { inputSchema: Schema },
): AgentTool<z.output<Schema>> {
  toolNameSchema.parse(tool.name);
  return tool as AgentTool<z.output<Schema>>;
}
