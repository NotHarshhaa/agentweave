import { randomUUID } from "node:crypto";
import type {
  MemoryEntryInput,
  MemoryEntryRecord,
  MemoryInput,
  MemoryMatch,
  MemoryRecord,
} from "@agentweave/agent-core";
import { and, asc, count, desc, eq, getTableColumns, sql } from "drizzle-orm";
import type { Database } from "./client.js";
import { memories, memoryEntries, memoryPassages } from "./schema.js";
import { storable } from "./storable.js";
import { isUuid } from "./uuid.js";

export interface NewMemoryEntry extends MemoryEntryInput {
  memoryId: string;
  createdBy: string;
  executionId?: string;
  /** Saving again with the same key changes nothing. */
  saveKey?: string;
  passages: { text: string; embedding: number[] }[];
}

const { memoryId: _memoryId, saveKey: _saveKey, ...entryColumns } = getTableColumns(memoryEntries);

/** Texts with vectors that say what they mean. Needs PostgreSQL with pgvector. */
export class MemoryStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Returns null if the id is taken. */
  async create(input: MemoryInput, createdBy: string): Promise<MemoryRecord | null> {
    const [created] = await this.#db
      .insert(memories)
      .values({ ...storable(input), createdBy })
      .onConflictDoNothing()
      .returning();
    return created ? { ...created, entryCount: 0 } : null;
  }

  async get(id: string): Promise<MemoryRecord | null> {
    const [found] = await this.#select().where(eq(memories.id, id));
    return found ?? null;
  }

  async list(): Promise<MemoryRecord[]> {
    return this.#select().orderBy(asc(memories.name), asc(memories.id));
  }

  async delete(id: string): Promise<boolean> {
    const deleted = await this.#db
      .delete(memories)
      .where(eq(memories.id, id))
      .returning({ id: memories.id });
    return deleted.length > 0;
  }

  async addEntry({ passages, executionId, saveKey, ...entry }: NewMemoryEntry): Promise<string> {
    const id = randomUUID();
    return this.#db.transaction(async (tx) => {
      const [created] = await tx
        .insert(memoryEntries)
        .values({
          id,
          ...storable(entry),
          executionId: executionId ?? null,
          saveKey: saveKey ?? null,
        })
        .onConflictDoNothing({ target: memoryEntries.saveKey })
        .returning({ id: memoryEntries.id });
      if (!created) {
        const [saved] = await tx
          .select({ id: memoryEntries.id })
          .from(memoryEntries)
          .where(eq(memoryEntries.saveKey, saveKey!));
        return saved!.id;
      }
      await tx.insert(memoryPassages).values(
        passages.map(({ text, embedding }, position) => ({
          entryId: id,
          position,
          memoryId: entry.memoryId,
          text: storable(text),
          embedding,
        })),
      );
      return id;
    });
  }

  /** Newest first. */
  async listEntries(memoryId: string, limit = 100): Promise<MemoryEntryRecord[]> {
    return this.#db
      .select(entryColumns)
      .from(memoryEntries)
      .where(eq(memoryEntries.memoryId, memoryId))
      .orderBy(desc(memoryEntries.createdAt))
      .limit(limit);
  }

  async deleteEntry(memoryId: string, id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const deleted = await this.#db
      .delete(memoryEntries)
      .where(and(eq(memoryEntries.id, id), eq(memoryEntries.memoryId, memoryId)))
      .returning({ id: memoryEntries.id });
    return deleted.length > 0;
  }

  /** The passages that are closest in meaning, best first. Compares with all of the memory. */
  async search(memoryId: string, embedding: number[], limit: number): Promise<MemoryMatch[]> {
    const distance = sql<number>`${memoryPassages.embedding} <=> ${JSON.stringify(embedding)}::vector`;
    return this.#db
      .select({
        entryId: memoryPassages.entryId,
        title: memoryEntries.title,
        text: memoryPassages.text,
        score: sql<number>`1 - (${distance})`.mapWith(Number),
      })
      .from(memoryPassages)
      .innerJoin(memoryEntries, eq(memoryEntries.id, memoryPassages.entryId))
      .where(eq(memoryPassages.memoryId, memoryId))
      .orderBy(distance)
      .limit(limit);
  }

  #select() {
    return this.#db
      .select({ ...getTableColumns(memories), entryCount: count(memoryEntries.id) })
      .from(memories)
      .leftJoin(memoryEntries, eq(memoryEntries.memoryId, memories.id))
      .groupBy(memories.id)
      .$dynamic();
  }
}
