import { mcpServerInputSchema } from "@agentweave/agent-core";
import type { McpServerInput, McpToolRecord } from "@agentweave/agent-core";
import type { McpServerStore } from "@agentweave/database";
import { Hono } from "hono";
import { ApiError, audit, readBody, requireAdmin } from "./http.js";
import type { Env } from "./http.js";

export interface McpOptions {
  store: Pick<McpServerStore, "create" | "delete" | "get" | "list" | "updateTools">;
  readTools: (server: McpServerInput) => Promise<McpToolRecord[]>;
}

/** Manages the MCP servers whose tools agents can use. Only for admins. */
export function mcpRoutes({ store, readTools }: McpOptions): Hono<Env> {
  const app = new Hono<Env>();
  const missing = () => new ApiError(404, "mcp_server_not_found", "There is no such MCP server.");

  app.use(async (c, next) => {
    requireAdmin(c);
    return next();
  });

  app.get("/", async (c) => c.json({ servers: await store.list() }));

  app.post("/", async (c) => {
    const server = await readBody(c, mcpServerInputSchema);
    const taken = () => new ApiError(409, "id_taken", `There is already a server "${server.id}".`);
    if (await store.get(server.id)) throw taken();
    const created = await store.create(server, await read(server));
    if (!created) throw taken();
    audit(c, "mcp_server.added", server.id, { url: withoutQuery(server.url) });
    return c.json(created, 201);
  });

  // The tools only change when somebody asks, so that a server cannot change what agents are told.
  app.post("/:id/sync", async (c) => {
    const server = await store.get(c.req.param("id"));
    if (!server) throw missing();
    const updated = await store.updateTools(server.id, await read(server));
    if (!updated) throw missing();
    audit(c, "mcp_server.synced", server.id, { tools: updated.tools.length });
    return c.json(updated);
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    if (!(await store.delete(id))) throw missing();
    audit(c, "mcp_server.removed", id);
    return c.body(null, 204);
  });

  async function read(server: McpServerInput): Promise<McpToolRecord[]> {
    try {
      return await readTools(server);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ApiError(502, "mcp_server_error", message);
    }
  }

  return app;
}

/** Some addresses hold a secret in the part that is left out, or as a password. */
const withoutQuery = (url: string) => new URL(url).origin + new URL(url).pathname;
