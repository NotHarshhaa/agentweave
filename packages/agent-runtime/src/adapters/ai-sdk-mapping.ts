import { AgentWeaveError, toJsonValue } from "@agentweave/agent-core";
import type { AgentDefinition, ExecutionError, TokenUsage } from "@agentweave/agent-core";
import type { LanguageModelUsage } from "ai";

/** The agent's model settings as AI SDK options, leaving out those that are not set. */
export function modelSettings(agent: AgentDefinition) {
  const { temperature, maxOutputTokens } = agent.model.settings ?? {};
  return {
    ...(temperature === undefined ? {} : { temperature }),
    ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
  };
}

/** Providers may leave counts out. Those count as zero. */
export function toTokenUsage(usage: LanguageModelUsage): TokenUsage {
  const inputTokens = usage.inputTokens ?? 0;
  const outputTokens = usage.outputTokens ?? 0;
  return {
    inputTokens,
    outputTokens,
    totalTokens: usage.totalTokens ?? inputTokens + outputTokens,
  };
}

export function toExecutionError(error: unknown): ExecutionError {
  return {
    code: error instanceof AgentWeaveError ? error.code : "model_error",
    message: errorMessage(error),
  };
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : JSON.stringify(toJsonValue(error));
}
