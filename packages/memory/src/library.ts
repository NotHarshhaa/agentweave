import { splitText } from "@agentweave/agent-core";
import type { MemoryEntryInput, MemoryMatch, MemoryRecord } from "@agentweave/agent-core";

/** Keeps the texts and their vectors. `MemoryStore` in packages/database does so. */
export interface MemoryStorage {
  list(): Promise<MemoryRecord[]>;
  addEntry(entry: {
    memoryId: string;
    title: string;
    text: string;
    createdBy: string;
    executionId?: string;
    saveKey?: string;
    passages: { text: string; embedding: number[] }[];
  }): Promise<string>;
  search(memoryId: string, embedding: number[], limit: number): Promise<MemoryMatch[]>;
}

export interface MemoryLibraryOptions {
  store: MemoryStorage;
  /** See `createEmbedder` in packages/providers. */
  embed: (
    model: MemoryRecord["embedding"],
    texts: string[],
    abortSignal?: AbortSignal,
  ) => Promise<number[][]>;
}

export interface SaveOptions {
  createdBy: string;
  executionId?: string;
  /** Saving again with the same key changes nothing. */
  saveKey?: string;
  abortSignal?: AbortSignal | undefined;
}

type Memory = Pick<MemoryRecord, "id" | "embedding">;

/** Adds texts to memories, and finds them again by what they mean. */
export class MemoryLibrary {
  readonly #store: MemoryStorage;
  readonly #embed: MemoryLibraryOptions["embed"];

  constructor({ store, embed }: MemoryLibraryOptions) {
    this.#store = store;
    this.#embed = embed;
  }

  list(): Promise<MemoryRecord[]> {
    return this.#store.list();
  }

  /** Returns the id of the entry. */
  async save(
    memory: Memory,
    { title, text }: MemoryEntryInput,
    { abortSignal, ...origin }: SaveOptions,
  ): Promise<string> {
    const passages = splitText(text);
    // The title often says what a passage from the middle is about.
    const embeddings = await this.#embed(
      memory.embedding,
      passages.map((passage) => `${title}\n\n${passage}`),
      abortSignal,
    );
    return this.#store.addEntry({
      memoryId: memory.id,
      title,
      text,
      ...origin,
      passages: passages.map((passage, index) => ({
        text: passage,
        embedding: embeddings[index]!,
      })),
    });
  }

  async search(
    memory: Memory,
    query: string,
    { limit = 5, abortSignal }: { limit?: number; abortSignal?: AbortSignal | undefined } = {},
  ): Promise<MemoryMatch[]> {
    const [embedding] = await this.#embed(memory.embedding, [query], abortSignal);
    return this.#store.search(memory.id, embedding!, limit);
  }
}
