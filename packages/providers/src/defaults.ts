import { AgentWeaveError } from "@agentweave/agent-core";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createGateway } from "ai";
import { ModelProviderRegistry } from "./registry.js";

export class ProviderNotConfiguredError extends AgentWeaveError {
  constructor(variable: string) {
    super("provider_not_configured", `Set ${variable} to use this model provider.`);
  }
}

/**
 * Creates a registry with the built-in providers, configured from environment variables. A
 * provider's variables are only required once an agent uses it.
 */
export function createDefaultProviderRegistry(
  env: Record<string, string | undefined> = process.env,
): ModelProviderRegistry {
  const required = (variable: string): string => {
    const value = env[variable];
    if (!value) throw new ProviderNotConfiguredError(variable);
    return value;
  };

  const openAICompatible = () => {
    const apiKey = env.OPENAI_COMPATIBLE_API_KEY;
    return createOpenAICompatible({
      name: "openai-compatible",
      baseURL: required("OPENAI_COMPATIBLE_BASE_URL"),
      // Without this, streamed responses carry no token usage.
      includeUsage: true,
      ...(apiKey ? { apiKey } : {}),
    });
  };

  return new ModelProviderRegistry()
    .register("google", {
      languageModel: (modelId) =>
        createGoogle({ apiKey: required("GOOGLE_GENERATIVE_AI_API_KEY") }).languageModel(modelId),
      embeddingModel: (modelId) =>
        createGoogle({ apiKey: required("GOOGLE_GENERATIVE_AI_API_KEY") }).embeddingModel(modelId),
    })
    .register("openai", {
      languageModel: (modelId) =>
        createOpenAI({ apiKey: required("OPENAI_API_KEY") }).languageModel(modelId),
      embeddingModel: (modelId) =>
        createOpenAI({ apiKey: required("OPENAI_API_KEY") }).embeddingModel(modelId),
    })
    .register("anthropic", {
      languageModel: (modelId) =>
        createAnthropic({ apiKey: required("ANTHROPIC_API_KEY") }).languageModel(modelId),
    })
    .register("gateway", {
      languageModel: (modelId) =>
        createGateway({ apiKey: required("AI_GATEWAY_API_KEY") }).languageModel(modelId),
      embeddingModel: (modelId) =>
        createGateway({ apiKey: required("AI_GATEWAY_API_KEY") }).embeddingModel(modelId),
    })
    .register("openai-compatible", {
      languageModel: (modelId) => openAICompatible().languageModel(modelId),
      embeddingModel: (modelId) => openAICompatible().embeddingModel(modelId),
    });
}
