import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import {
  createDefaultProviderRegistry,
  EmbeddingUnsupportedError,
  ModelProviderRegistry,
  ProviderNotConfiguredError,
  UnknownProviderError,
} from "../src/index.js";

describe("ModelProviderRegistry", () => {
  it("resolves a model from the provider it is registered with", () => {
    const registry = new ModelProviderRegistry().register("custom", {
      languageModel: (modelId) => new MockLanguageModelV4({ modelId }),
    });

    expect(registry.resolve({ provider: "custom", modelId: "m1" })).toMatchObject({
      modelId: "m1",
    });
  });

  it("says which providers have embedding models", () => {
    const registry = createDefaultProviderRegistry({ GOOGLE_GENERATIVE_AI_API_KEY: "key" });
    expect(registry.listEmbedding()).toEqual(["google", "openai", "gateway", "openai-compatible"]);
    const resolve = (provider: string) => () =>
      registry.resolveEmbedding({ provider, modelId: "m1" });
    expect(resolve("google")()).toMatchObject({ modelId: "m1" });
    expect(resolve("anthropic")).toThrow(EmbeddingUnsupportedError);
    expect(resolve("openai")).toThrow(ProviderNotConfiguredError);
    expect(resolve("nope")).toThrow(UnknownProviderError);
  });

  it("names the registered providers when one is unknown", () => {
    const registry = createDefaultProviderRegistry({});
    const resolve = () => registry.resolve({ provider: "nope", modelId: "m1" });

    expect(resolve).toThrow(UnknownProviderError);
    expect(resolve).toThrow("google, openai, anthropic, gateway, openai-compatible");
  });
});

describe("createDefaultProviderRegistry", () => {
  const providers = [
    ["google", "GOOGLE_GENERATIVE_AI_API_KEY", "key"],
    ["openai", "OPENAI_API_KEY", "key"],
    ["anthropic", "ANTHROPIC_API_KEY", "key"],
    ["gateway", "AI_GATEWAY_API_KEY", "key"],
    ["openai-compatible", "OPENAI_COMPATIBLE_BASE_URL", "http://localhost:11434/v1"],
  ] as const;

  it.each(providers)("creates %s models once %s is set", (provider, variable, value) => {
    const registry = createDefaultProviderRegistry({ [variable]: value });
    expect(registry.resolve({ provider, modelId: "m1" })).toMatchObject({ modelId: "m1" });
  });

  it.each(providers)("asks for the %s variable %s when it is empty", (provider, variable) => {
    const registry = createDefaultProviderRegistry({ [variable]: "" });
    const resolve = () => registry.resolve({ provider, modelId: "m1" });
    expect(resolve).toThrow(ProviderNotConfiguredError);
    expect(resolve).toThrow(variable);
  });
});
