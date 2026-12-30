import { randomUUID } from "node:crypto";
import { defineAgent } from "@agentweave/agent-core";
import { executionStoreContract } from "@agentweave/agent-core/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PostgresExecutionStore } from "../src/index.js";
import { targets } from "./databases.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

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
