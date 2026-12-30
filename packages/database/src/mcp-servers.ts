import type { McpServerInput, McpServerRecord, McpToolRecord } from "@agentweave/agent-core";
import { asc, eq } from "drizzle-orm";
import type { Database } from "./client.js";
import { mcpServers } from "./schema.js";
import { storable } from "./storable.js";

/** The MCP servers that agents can use, with their tools as they were when last read. */
export class McpServerStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Returns null if there is already a server with that id. */
  async create(server: McpServerInput, tools: McpToolRecord[]): Promise<McpServerRecord | null> {
    const [created] = await this.#db
      .insert(mcpServers)
      .values({ ...server, tools: storable(tools) })
      .onConflictDoNothing()
      .returning();
    return created ?? null;
  }

  async get(id: string): Promise<McpServerRecord | null> {
    const [server] = await this.#db.select().from(mcpServers).where(eq(mcpServers.id, id));
    return server ?? null;
  }

  async list(): Promise<McpServerRecord[]> {
    return this.#db.select().from(mcpServers).orderBy(asc(mcpServers.id));
  }

  /** Replaces the stored tools. Returns null if there is no such server. */
  async updateTools(id: string, tools: McpToolRecord[]): Promise<McpServerRecord | null> {
    const [updated] = await this.#db
      .update(mcpServers)
      .set({ tools: storable(tools), syncedAt: new Date() })
      .where(eq(mcpServers.id, id))
      .returning();
    return updated ?? null;
  }

  async delete(id: string): Promise<boolean> {
    const deleted = await this.#db
      .delete(mcpServers)
      .where(eq(mcpServers.id, id))
      .returning({ id: mcpServers.id });
    return deleted.length > 0;
  }
}
