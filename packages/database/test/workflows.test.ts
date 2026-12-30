import { randomUUID } from "node:crypto";
import { defineAgent, workflowDefinitionSchema } from "@agentweave/agent-core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PostgresExecutionStore, WorkflowRunStore, WorkflowStore } from "../src/index.js";
import { targets } from "./databases.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const agent = defineAgent({
  id: "worker",
  name: "Worker",
  model: { provider: "test", modelId: "test" },
  instructions: "Work.",
});
const step = (id: string, prompt: string) => ({ id, agent: "worker", prompt });
const diamond = workflowDefinitionSchema.parse({
  id: "diamond",
  name: "Diamond",
  steps: [
    step("first", "{{input}}"),
    step("left", "L {{steps.first}}"),
    step("right", "R {{steps.first}}"),
    step("join", "{{steps.left}}{{steps.right}}"),
  ],
});
const agents = Object.fromEntries(diamond.steps.map(({ id }) => [id, { agent }]));

describe.each(targets)("workflows on $name", ({ open, skip }) => {
  describe.skipIf(skip)("", () => {
    let database: Awaited<ReturnType<typeof open>>;
    let runs: WorkflowRunStore;
    let store: PostgresExecutionStore;

    beforeAll(async () => {
      database = await open();
      await database.migrate();
      runs = new WorkflowRunStore(database.db);
      store = new PostgresExecutionStore(database.db);
    }, 60_000);
    afterAll(() => database.close());

    const start = () =>
      runs.create({ definition: diamond, agents, input: { prompt: "Go" }, startedBy: "Me" });
    const complete = async (id: string, text: string) => {
      await store.startAttempt(id, { type: "model", step: 1 });
      const data = { text, finishReason: "stop" };
      await store.finishExecution(id, { type: "agent.completed", data });
    };
    const statuses = async (id: string) => (await runs.get(id))!.steps.map(({ status }) => status);

    it("stores definitions", async () => {
      const workflows = new WorkflowStore(database.db, "default");
      const id = `w-${randomUUID()}`;
      const definition = { ...diamond, id };
      expect(await workflows.create(definition, "Me")).toMatchObject({ id, createdBy: "Me" });
      expect(await workflows.create(definition, "Me")).toBeNull();
      expect(await workflows.update({ ...definition, name: "New" })).toMatchObject({
        definition: { name: "New" },
      });
      expect(await workflows.delete(id)).toBe(true);
      expect(await workflows.get(id)).toBeNull();
      expect(await workflows.update(definition)).toBeNull();
    });

    it("starts every step once, even if several processes notice at the same time", async () => {
      const { id, started } = await start();
      expect(started).toHaveLength(1);
      await complete(started[0]!, "1");
      const many = await Promise.all(
        Array.from({ length: 8 }, () => runs.advanceAfter(started[0]!)),
      );
      const second = many.flatMap((changes) => changes.started);
      expect(second).toHaveLength(2);
      expect(await statuses(id)).toEqual(["completed", "queued", "queued", "pending"]);

      // Both end at once, and each looks for what comes next.
      const last = await Promise.all(
        second.map(async (executionId) => {
          await complete(executionId, "x");
          return runs.advanceAfter(executionId);
        }),
      );
      const [join, ...others] = last.flatMap((changes) => changes.started);
      expect(others).toEqual([]);
      expect((await store.getExecution(join!))?.input.prompt).toBe("xx");
      expect(await runs.listActive()).toContain(id);
      await complete(join!, "Done");
      await runs.advance(id);
      expect(await runs.get(id)).toMatchObject({ status: "completed", output: "Done" });
      expect(await runs.listActive()).not.toContain(id);
      expect(await runs.advance(id)).toEqual({ started: [], wake: [] });
    });

    it("stops the other steps when one fails", async () => {
      const { id, started } = await start();
      await complete(started[0]!, "1");
      const { started: both } = await runs.advance(id);
      const error = { code: "timeout", message: "Too slow" };
      await store.finishExecution(both[0]!, { type: "agent.failed", data: { error } });
      expect(await runs.advance(id)).toEqual({ started: [], wake: [both[1]] });
      expect(await runs.get(id)).toMatchObject({
        status: "failed",
        error: { message: 'Step "left" failed: Too slow' },
        steps: [{}, { status: "failed" }, { status: "cancelled" }, { status: "skipped" }],
      });
    });

    it("cancels a run with its steps, and nothing starts afterwards", async () => {
      const { id, started } = await start();
      expect(await runs.cancel(id)).toEqual({ started: [], wake: started });
      expect(await runs.advanceAfter(started[0]!)).toEqual({ started: [], wake: [] });
      expect((await runs.get(id))?.status).toBe("cancelled");
      expect(await runs.cancel(id)).toEqual({ started: [], wake: [] });
      expect(await runs.advanceAfter(randomUUID())).toEqual({ started: [], wake: [] });
      expect(await runs.get("no-uuid")).toBeNull();
    });
  });
});
