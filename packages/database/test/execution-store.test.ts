import { randomUUID } from "node:crypto";
import { defineAgent } from "@agentweave/agent-core";
import { executionStoreContract } from "@agentweave/agent-core/testing";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectDatabase, migrationsFolder, PostgresExecutionStore } from "../src/index.js";
import type { Database } from "../src/index.js";

/** PGlite is PostgreSQL compiled to WebAssembly, so these tests need no database server. */
async function openPglite() {
  const client = new PGlite();
  const db = drizzle(client, { casing: "snake_case" });
  return {
    db: db as Database,
    migrate: () => migrate(db, { migrationsFolder }),
    close: () => client.close(),
  };
}

const serverUrl = process.env.TEST_DATABASE_URL;
const targets = [
  { name: "PGlite", open: openPglite, skip: false },
  {
    name: "PostgreSQL server (TEST_DATABASE_URL)",
    open: async () => connectDatabase(serverUrl!),
    skip: !serverUrl,
  },
];

describe.each(targets)("PostgresExecutionStore on $name", ({ open, skip }) => {
  describe.skipIf(skip)("", () => {
    let database: Awaited<ReturnType<typeof open>>;
    let store: PostgresExecutionStore;

    beforeAll(async () => {
      database = await open();
      await database.migrate();
      store = new PostgresExecutionStore(database.db);
    }, 60_000);
    afterAll(() => database.close());

    it.each(executionStoreContract)("$name", ({ run }) => run(store));

    it("stores text that PostgreSQL would reject", async () => {
      const agent = defineAgent({
        id: `agent-${randomUUID()}`,
        name: "Test agent",
        model: { provider: "test", modelId: "test-model" },
        instructions: "Be helpful.",
      });
      const { id } = await store.createExecution({
        id: randomUUID(),
        agent,
        input: { prompt: "nul \0 and half an emoji \ud83d" },
        metadata: {},
      });

      expect((await store.getExecution(id))?.input.prompt).toBe(
        "nul \ufffd and half an emoji \ufffd",
      );
    });

    it("can migrate a database that is already up to date", async () => {
      await expect(database.migrate()).resolves.not.toThrow();
    });
  });
});
