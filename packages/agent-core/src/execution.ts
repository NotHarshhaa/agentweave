import { z } from "zod";
import { modelReferenceSchema } from "./agent.js";
import type { AgentDefinition } from "./agent.js";
import type { JsonValue } from "./json.js";

export const executionStatusSchema = z.enum([
  "queued",
  "running",
  /** A person has to approve a tool call before it goes on. */
  "waiting",
  "completed",
  "failed",
  "cancelled",
]);

export const historyMessageSchema = z.strictObject({
  role: z.enum(["user", "assistant"]),
  text: z.string().min(1),
});

export const executionInputSchema = z.strictObject({
  prompt: z.string().min(1),
  /** What was said before the prompt, oldest first. */
  history: z.array(historyMessageSchema).max(200).optional(),
});

export const tokenUsageSchema = z.object({
  inputTokens: z.number(),
  outputTokens: z.number(),
  totalTokens: z.number(),
});

export const executionErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
});

export const executionOutputSchema = z.object({
  text: z.string(),
  /** Why the model stopped. "length" means the text was cut off. */
  finishReason: z.string(),
});

const jsonSchema: z.ZodType<JsonValue> = z.json();

/** Which try this is, when earlier ones were interrupted. Absent on the first. */
const attempt = z.int().positive().optional();

const toolCallFields = {
  step: z.int(),
  toolCallId: z.string(),
  toolName: z.string(),
};

/** What happened, before the event is given an id and a place in the execution's history. */
export const executionEventDraftSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("execution.started"),
    data: z.object({ model: modelReferenceSchema }),
  }),
  z.object({
    /** When a step starts again, the output it has had so far no longer counts. */
    type: z.literal("agent.step.started"),
    data: z.object({ step: z.int(), attempt }),
  }),
  z.object({
    type: z.literal("agent.output.delta"),
    data: z.object({ step: z.int(), text: z.string() }),
  }),
  z.object({
    type: z.literal("agent.step.completed"),
    data: z.object({
      step: z.int(),
      text: z.string(),
      finishReason: z.string(),
      usage: tokenUsageSchema,
    }),
  }),
  z.object({
    type: z.literal("tool.approval.requested"),
    data: z.object({ ...toolCallFields, input: jsonSchema, approvalId: z.uuid() }),
  }),
  z.object({
    type: z.literal("tool.approval.resolved"),
    data: z.object({
      ...toolCallFields,
      approvalId: z.uuid(),
      approved: z.boolean(),
      reason: z.string().optional(),
      decidedBy: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal("tool.call.started"),
    data: z.object({ ...toolCallFields, input: jsonSchema, attempt }),
  }),
  z.object({
    type: z.literal("tool.call.completed"),
    data: z.object({ ...toolCallFields, output: jsonSchema }),
  }),
  z.object({
    type: z.literal("tool.call.failed"),
    data: z.object({ ...toolCallFields, error: executionErrorSchema }),
  }),
  z.object({
    type: z.literal("agent.completed"),
    data: executionOutputSchema,
  }),
  z.object({
    type: z.literal("agent.failed"),
    data: z.object({ error: executionErrorSchema }),
  }),
  z.object({
    type: z.literal("execution.cancelled"),
    data: z.object({ reason: z.string() }),
  }),
]);

export const executionEventSchema = z
  .object({
    id: z.uuid(),
    executionId: z.uuid(),
    /** Position in the execution's history: 1, 2, 3 and so on, without gaps. */
    sequence: z.int().positive(),
    timestamp: z.iso.datetime(),
  })
  .and(executionEventDraftSchema);

export type ExecutionStatus = z.output<typeof executionStatusSchema>;
export type HistoryMessage = z.output<typeof historyMessageSchema>;
export type ExecutionInput = z.output<typeof executionInputSchema>;
export type ExecutionOutput = z.output<typeof executionOutputSchema>;
export type ExecutionError = z.output<typeof executionErrorSchema>;
export type TokenUsage = z.output<typeof tokenUsageSchema>;
export type ExecutionEventDraft = z.output<typeof executionEventDraftSchema>;
export type ExecutionEvent = z.output<typeof executionEventSchema>;
export type ExecutionEventType = ExecutionEvent["type"];

export interface ExecutionRecord {
  id: string;
  projectId: string;
  agentId: string;
  /** Version of the agent definition this execution ran with. */
  agentVersion: number;
  /** The exact definition behind `agentVersion`. */
  agent: AgentDefinition;
  status: ExecutionStatus;
  input: ExecutionInput;
  output: ExecutionOutput | null;
  error: ExecutionError | null;
  metadata: Record<string, JsonValue>;
  /** Whether a worker runs it, so that it can be resumed. Otherwise it ends with its process. */
  durable: boolean;
  /** Nobody is there to approve tool calls, so those that need approval are refused. */
  unattended: boolean;
  usage: TokenUsage;
  /** What its model calls cost, in US dollars. Null if the model has no price. */
  cost: number | null;
  /** Sequence of the last recorded event, or 0 when there are none. */
  lastSequence: number;
  /** The latest step to start, and its latest attempt. */
  currentStep: { step: number; attempt: number } | null;
  /** How many tool calls wait for a person. */
  pendingApprovals: number;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

export interface ToolInvocationRecord {
  executionId: string;
  step: number;
  toolCallId: string;
  toolName: string;
  /** "interrupted" means the execution ended before the tool returned. */
  status: "running" | "completed" | "failed" | "interrupted";
  /** How many times the call was started. More than 1 means that it was interrupted. */
  attempts: number;
  input: JsonValue;
  output: JsonValue;
  error: ExecutionError | null;
  startedAt: Date;
  completedAt: Date | null;
}
