import { AgentWeaveError } from "@agentweave/agent-core";
import type { ModelReference } from "@agentweave/agent-core";
import type { LanguageModel } from "ai";

/** Anything that can look up a language model by id. AI SDK providers match this as they are. */
export interface ModelProvider {
  languageModel(modelId: string): LanguageModel;
}

export class UnknownProviderError extends AgentWeaveError {
  constructor(providerId: string, known: string[]) {
    super(
      "unknown_provider",
      `Model provider "${providerId}" is not registered. Registered providers: ${known.join(", ") || "none"}.`,
    );
  }
}

/** Maps the provider ids used in agent definitions to model providers. */
export class ModelProviderRegistry {
  readonly #providers = new Map<string, ModelProvider>();

  /** Adds a provider, replacing any other with the same id. */
  register(id: string, provider: ModelProvider): this {
    this.#providers.set(id, provider);
    return this;
  }

  resolve({ provider: id, modelId }: Pick<ModelReference, "provider" | "modelId">): LanguageModel {
    const provider = this.#providers.get(id);
    if (!provider) throw new UnknownProviderError(id, this.list());
    return provider.languageModel(modelId);
  }

  list(): string[] {
    return [...this.#providers.keys()];
  }
}
