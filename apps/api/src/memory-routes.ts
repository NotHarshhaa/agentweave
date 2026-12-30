import { memoryEntryInputSchema, memoryInputSchema } from "@agentweave/agent-core";
import type { MemoryStore } from "@agentweave/database";
import type { MemoryLibrary } from "@agentweave/memory";
import { Hono } from "hono";
import { z } from "zod";
import { ApiError, audit, readBody } from "./http.js";
import type { Env } from "./http.js";

export interface MemoryOptions {
  store: Pick<MemoryStore, "create" | "delete" | "deleteEntry" | "get" | "list" | "listEntries">;
  library: Pick<MemoryLibrary, "save" | "search">;
  /** Ids of the model providers with embedding models. */
  providers: readonly string[];
}

const searchSchema = z.strictObject({
  query: z.string().trim().min(1).max(2000),
  limit: z.int().min(1).max(20).default(5),
});

const notFound = () => new ApiError(404, "memory_not_found", "There is no such memory.");

/** Texts that agents can search by meaning. */
export function memoryRoutes({ store, library, providers }: MemoryOptions): Hono<Env> {
  const app = new Hono<Env>();

  app.get("/", async (c) => c.json({ memories: await store.list() }));

  app.post("/", async (c) => {
    const input = await readBody(c, memoryInputSchema);
    if (!providers.includes(input.embedding.provider)) {
      const message = `"${input.embedding.provider}" has no embedding models. Use one of: ${providers.join(", ")}.`;
      throw new ApiError(400, "embedding_unsupported", message);
    }
    const created = await store.create(input, c.get("caller").name);
    if (!created) {
      throw new ApiError(409, "id_taken", `There is already a memory "${input.id}".`);
    }
    audit(c, "memory.created", created.id);
    return c.json(created, 201);
  });

  app.get("/:id", async (c) => {
    const memory = await find(c.req.param("id"));
    return c.json({ ...memory, entries: await store.listEntries(memory.id) });
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    if (!(await store.delete(id))) throw notFound();
    audit(c, "memory.deleted", id);
    return c.body(null, 204);
  });

  app.post("/:id/entries", async (c) => {
    const memory = await find(c.req.param("id"));
    const entry = await readBody(c, memoryEntryInputSchema);
    const createdBy = c.get("caller").name;
    const id = await embedding(() => library.save(memory, entry, { createdBy }));
    audit(c, "memory_entry.added", memory.id, { entryId: id });
    return c.json({ id }, 201);
  });

  app.delete("/:id/entries/:entryId", async (c) => {
    const { id, entryId } = c.req.param();
    if (!(await store.deleteEntry(id, entryId))) {
      throw new ApiError(404, "entry_not_found", "There is no such entry.");
    }
    audit(c, "memory_entry.deleted", id, { entryId });
    return c.body(null, 204);
  });

  app.post("/:id/search", async (c) => {
    const memory = await find(c.req.param("id"));
    const { query, limit } = await readBody(c, searchSchema);
    return c.json({ matches: await embedding(() => library.search(memory, query, { limit })) });
  });

  async function find(id: string) {
    const memory = await store.get(id);
    if (!memory) throw notFound();
    return memory;
  }

  return app;
}

/** The model may not exist, or its key may be missing. Whoever set up the memory can fix that. */
async function embedding<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const { name = "", code } = error as { name?: string; code?: unknown };
    if (code !== "provider_not_configured" && !name.startsWith("AI_")) throw error;
    console.error("The embedding model failed.", error);
    const message =
      "The embedding model did not answer. Check its name and its provider's API key.";
    throw new ApiError(502, "embedding_failed", message);
  }
}
