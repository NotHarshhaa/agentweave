import { mcpServerInputSchema } from "@agentweave/agent-core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { McpServerStore } from "../src/index.js";
import { targets } from "./databases.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

describe.each(targets)("McpServerStore on $name", ({ open, skip }) => {
  describe.skipIf(skip)("", () => {
    let database: Awaited<ReturnType<typeof open>>;
    let servers: McpServerStore;

    beforeAll(async () => {
      database = await open();
      await database.migrate();
      servers = new McpServerStore(database.db);
    }, 60_000);
    afterAll(() => database.close());

    it("stores servers with their tools", async () => {
      const tool = {
        name: "docs__search",
        remoteName: "search",
        // PostgreSQL cannot store NUL characters.
        description: "Sear\u0000ches",
        inputSchema: { type: "object" },
      };
      const input = mcpServerInputSchema.parse({
        id: "docs",
        name: "Docs",
        url: "https://x.y/mcp",
      });
      const created = await servers.create(input, [tool]);
      expect(created).toMatchObject({ ...input, tools: [{ remoteName: "search" }] });
      expect(await servers.create({ ...input, name: "Other" }, [])).toBeNull();
      expect(await servers.get("docs")).toEqual(created);

      const updated = await servers.updateTools("docs", []);
      expect(updated?.tools).toEqual([]);
      expect(updated!.syncedAt.getTime()).toBeGreaterThanOrEqual(created!.syncedAt.getTime());
      expect(await servers.list()).toEqual([updated]);

      expect(await servers.delete("docs")).toBe(true);
      expect(await servers.delete("docs")).toBe(false);
      expect(await servers.updateTools("docs", [])).toBeNull();
    });
  });
});
