import { toolNameSchema } from "@agentweave/agent-core";
import type { AgentDefinition, JsonValue, ToolPermission } from "@agentweave/agent-core";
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
   * What the model is told about the input, when that is not the same as `inputSchema`. For tools
   * whose description comes from elsewhere as a JSON Schema.
   */
  jsonSchema?: Record<string, JsonValue>;
  /**
   * Whether calls need a person's approval. An agent can override this in its `permissions`.
   * Defaults to "allow".
   */
  permission?: ToolPermission;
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

/** What an agent may do with a tool: its own setting, or else the tool's. */
export function toolPermission(agent: AgentDefinition, tool: AgentTool): ToolPermission {
  return agent.permissions?.[tool.name] ?? tool.permission ?? "allow";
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
