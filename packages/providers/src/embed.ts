import { embedMany } from "ai";
import type { ModelProviderRegistry } from "./registry.js";

/** Turns texts into vectors that are close to each other if the texts mean similar things. */
export type EmbedTexts = (
  model: { provider: string; modelId: string },
  texts: string[],
  abortSignal?: AbortSignal,
) => Promise<number[][]>;

export function createEmbedder(providers: ModelProviderRegistry): EmbedTexts {
  return async (model, texts, abortSignal) => {
    const { embeddings } = await embedMany({
      model: providers.resolveEmbedding(model),
      values: texts,
      maxParallelCalls: 2,
      ...(abortSignal && { abortSignal }),
    });
    return embeddings;
  };
}
