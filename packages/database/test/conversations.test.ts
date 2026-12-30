import { randomUUID } from "node:crypto";
import { defineAgent } from "@agentweave/agent-core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ConversationStore, PostgresExecutionStore } from "../src/index.js";
import { targets } from "./databases.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const agent = defineAgent({
  id: "talker",
  name: "Talker",
  model: { provider: "test", modelId: "test" },
  instructions: "Talk.",
});

describe.each(targets)("conversations on $name", ({ open, skip }) => {
  describe.skipIf(skip)("", () => {
    let database: Awaited<ReturnType<typeof open>>;
    let conversations: ConversationStore;
    let store: PostgresExecutionStore;

    beforeAll(async () => {
      database = await open();
      await database.migrate();
      conversations = new ConversationStore(database.db, "default");
      store = new PostgresExecutionStore(database.db);
    }, 60_000);
    afterAll(() => database.close());

    const say = async (conversationId: string, prompt: string) => {
      const turn = await conversations.addTurn({ conversationId, prompt, agent });
      return turn === null || turn === "busy" ? turn : turn.executionId;
    };
    const answer = async (id: string, text: string) => {
      await store.startAttempt(id, { type: "model", step: 1 });
      const data = { text, finishReason: "stop" };
      await store.finishExecution(id, { type: "agent.completed", data });
    };

    it("gives each message what was said before", async () => {
      const { id } = await conversations.create("talker", "Me");
      const first = (await say(id, "My name\nis Ada."))!;
      expect((await store.getExecution(first))!.input).toEqual({ prompt: "My name\nis Ada." });
      await answer(first, "Hello Ada");
      const second = (await say(id, "Who am I?"))!;
      expect(await store.getExecution(second)).toMatchObject({
        durable: true,
        input: {
          prompt: "Who am I?",
          history: [
            { role: "user", text: "My name\nis Ada." },
            { role: "assistant", text: "Hello Ada" },
          ],
        },
      });
      expect(await conversations.get(id)).toMatchObject({
        title: "My name is Ada.",
        turns: [
          { executionId: first, output: "Hello Ada", status: "completed" },
          { executionId: second, prompt: "Who am I?", status: "queued" },
        ],
      });
    });

    it("takes one message at a time, even if two arrive together", async () => {
      const { id } = await conversations.create("talker", "Me");
      const results = await Promise.all([say(id, "a"), say(id, "b")]);
      expect(results.filter((result) => result === "busy")).toHaveLength(1);
      expect((await conversations.get(id))!.turns).toHaveLength(1);
    });

    it("lists the last used first, and keeps executions when deleted", async () => {
      const older = await conversations.create("talker", "Me");
      const newer = await conversations.create("talker", "Me");
      const executionId = (await say(older.id, "x"))!;
      const ids = (await conversations.list()).map(({ id }) => id);
      expect(ids.indexOf(older.id)).toBeLessThan(ids.indexOf(newer.id));
      expect(await conversations.delete(older.id)).toBe(true);
      expect(await conversations.get(older.id)).toBeNull();
      expect(await store.getExecution(executionId)).not.toBeNull();
    });

    it("knows nothing about other ids", async () => {
      expect(await say(randomUUID(), "x")).toBeNull();
      expect(await say("nonsense", "x")).toBeNull();
      expect(await conversations.delete("nonsense")).toBe(false);
    });
  });
});
