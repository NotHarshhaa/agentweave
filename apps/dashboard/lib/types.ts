import type {
  ExecutionError,
  ExecutionInput,
  ExecutionLimits,
  ExecutionOutput,
  ExecutionStatus,
  JsonValue,
  ModelReference,
  TokenUsage,
} from "@agentweave/agent-core";

// What the HTTP API returns. Dates arrive as ISO strings.

export interface Agent {
  id: string;
  name: string;
  description?: string;
  model: ModelReference;
  tools: { name: string; description: string }[];
  limits: ExecutionLimits;
}

export interface RunSummary {
  id: string;
  agentId: string;
  agentVersion: number;
  status: ExecutionStatus;
  input: ExecutionInput;
  error: ExecutionError | null;
  usage: TokenUsage;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface Run extends RunSummary {
  output: ExecutionOutput | null;
  metadata: Record<string, JsonValue>;
}

export const runStatuses = [
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
] as const satisfies readonly ExecutionStatus[];

export function isActive(status: ExecutionStatus): boolean {
  return status === "queued" || status === "running";
}
