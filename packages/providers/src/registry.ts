import { AgentWeaveError } from "@agentweave/agent-core";
import type { ModelReference } from "@agentweave/agent-core";
import type { EmbeddingModel, LanguageModel } from "ai";

/** Anything that can look up a language model by id. AI SDK providers match this as they are. */
export interface ModelProvider {
  languageModel(modelId: string): LanguageModel;
  /** Absent if the provider has no models that turn text into vectors. */
  embeddingModel?(modelId: string): EmbeddingModel;
}

export class UnknownProviderError extends AgentWeaveError {
  constructor(providerId: string, known: string[]) {
    super(
      "unknown_provider",
      `Model provider "${providerId}" is not registered. Registered providers: ${known.join(", ") || "none"}.`,
    );
  }
}

export class EmbeddingUnsupportedError extends AgentWeaveError {
  constructor(providerId: string) {
    super("embedding_unsupported", `Model provider "${providerId}" has no embedding models.`);
  }
}

const hasEmbeddings = (provider: ModelProvider): provider is Required<ModelProvider> =>
  "embeddingModel" in provider;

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

  resolveEmbedding({ provider: id, modelId }: { provider: string; modelId: string }) {
    const provider = this.#providers.get(id);
    if (!provider) throw new UnknownProviderError(id, this.list());
    if (!hasEmbeddings(provider)) throw new EmbeddingUnsupportedError(id);
    return provider.embeddingModel(modelId);
  }

  list(): string[] {
    return [...this.#providers.keys()];
  }

  /** Ids of the providers with embedding models. */
  listEmbedding(): string[] {
    return this.list().filter((id) => hasEmbeddings(this.#providers.get(id)!));
  }
}
