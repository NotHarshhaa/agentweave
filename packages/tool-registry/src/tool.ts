import { toolNameSchema } from "@agentweave/agent-core";
import type { z } from "zod";

export interface ToolContext {
  executionId: string;
  toolCallId: string;
  /**
   * The same every time this call is run again after a crash, and different for every other call.
   * Pass it to services that can ignore repeated requests.
   */
  idempotencyKey: string;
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
   * What a durable run does when the process died during this call, so that nobody knows whether it
   * took effect. "fail", the default, tells the model so. "retry" runs the tool again: use it for
   * tools that only read, or that pass on `idempotencyKey`.
   */
  onInterrupted?: "fail" | "retry";
  /**
   * Returns a JSON-serializable result. If it throws, the model sees the error message and can
   * react to it, so keep secrets out of error messages.
   */
  execute(input: Input, context: ToolContext): unknown;
}

/** Identifies one tool call. Some providers reuse tool call ids from one step to the next. */
export function toolIdempotencyKey(executionId: string, step: number, toolCallId: string): string {
  return `${executionId}:${step}:${toolCallId}`;
}

/** Defines a tool, inferring the type of `execute`'s input from the schema. */
export function defineTool<Schema extends z.ZodType>(
  tool: Omit<AgentTool<z.output<Schema>>, "inputSchema"> & { inputSchema: Schema },
): AgentTool<z.output<Schema>> {
  toolNameSchema.parse(tool.name);
  return tool as AgentTool<z.output<Schema>>;
}
