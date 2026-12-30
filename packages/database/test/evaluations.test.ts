import { randomUUID } from "node:crypto";
import { datasetSchema, defineAgent } from "@agentweave/agent-core";
import type { DatasetInput } from "@agentweave/agent-core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DatasetStore, EvaluationRunStore, PostgresExecutionStore } from "../src/index.js";
import { targets } from "./databases.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const agent = defineAgent({
  id: "tested",
  name: "Tested",
  model: { provider: "test", modelId: "test" },
  instructions: "Answer.",
});
const dataset = (id: string, cases: DatasetInput["cases"]) =>
  datasetSchema.parse({ id, name: id, judge: { provider: "test", modelId: "judge" }, cases });
const simple = (id: string): DatasetInput["cases"][number] => ({
  id,
  input: { prompt: id },
  checks: [{ type: "contains", value: "yes" }],
});
const judged: DatasetInput["cases"][number] = {
  id: "judged",
  input: { prompt: "Hello" },
  checks: [
    { type: "contains", value: "hi" },
    { type: "judge", criteria: "Is polite" },
  ],
};

describe.each(targets)("evaluations on $name", ({ open, skip }) => {
  describe.skipIf(skip)("", () => {
    let database: Awaited<ReturnType<typeof open>>;
    let runs: EvaluationRunStore;
    let store: PostgresExecutionStore;

    beforeAll(async () => {
      database = await open();
      await database.migrate();
      runs = new EvaluationRunStore(database.db);
      store = new PostgresExecutionStore(database.db);
    }, 60_000);
    afterAll(() => database.close());

    const start = (definition: ReturnType<typeof dataset>, draft = false) =>
      runs.create({ dataset: definition, agent, draft, startedBy: "Me" });
    const answer = async (id: string, text: string) => {
      await store.startAttempt(id, { type: "model", step: 1 });
      const data = { text, finishReason: "stop" };
      await store.finishExecution(id, { type: "agent.completed", data });
      return runs.advanceAfter(id);
    };

    it("stores datasets", async () => {
      const datasets = new DatasetStore(database.db, "default");
      const definition = dataset("stored", [simple("a")]);
      expect(await datasets.create(definition, "Me")).toMatchObject({ definition });
      expect(await datasets.create(definition, "Me")).toBeNull();
      expect(await datasets.update({ ...definition, name: "New" })).toMatchObject({
        definition: { name: "New" },
      });
      expect(await datasets.delete("stored")).toBe(true);
      expect(await datasets.update(definition)).toBeNull();
    });

    it("asks the agent, then the judge, and counts the results", async () => {
      const { id, started } = await start(dataset("judging", [judged]));
      expect(started).toHaveLength(1);
      expect(await store.getExecution(started[0]!)).toMatchObject({
        agent: { id: "tested" },
        unattended: true,
        durable: true,
      });
      const next = await answer(started[0]!, "Hi there");
      expect(next.started).toHaveLength(1);
      expect(await store.getExecution(next.started[0]!)).toMatchObject({
        agent: { id: "evaluation-judge", model: { modelId: "judge" } },
      });
      expect(await answer(next.started[0]!, "PASS It greets.")).toEqual({ started: [], wake: [] });
      expect(await runs.get(id)).toMatchObject({
        status: "completed",
        counts: { total: 1, passed: 1, failed: 0, error: 0 },
        cases: [{ status: "passed", checks: [{ passed: true }, { reason: "It greets." }] }],
      });
      expect(await runs.listActive()).not.toContain(id);
    });

    it("keeps five cases going, and starts each only once", async () => {
      const cases = Array.from({ length: 8 }, (_, index) => simple(`case-${index}`));
      const { id, started } = await start(dataset("many", cases));
      expect(started).toHaveLength(5);
      const both = await Promise.all([runs.advance(id), runs.advance(id)]);
      expect(both.flatMap((changes) => changes.started)).toEqual([]);
      expect((await answer(started[0]!, "no")).started).toHaveLength(1);
      await runs.cancel(id);
    });

    it("cancels what still runs", async () => {
      const { id, started } = await start(dataset("cancelled", [simple("a"), simple("b")]));
      await answer(started[0]!, "yes");
      expect((await runs.cancel(id)).wake).toEqual([started[1]]);
      expect(await runs.get(id)).toMatchObject({
        status: "cancelled",
        counts: { passed: 1, error: 1 },
      });
      expect(await store.getExecution(started[1]!)).toMatchObject({ status: "cancelled" });
      expect((await runs.cancel(id)).wake).toEqual([]);
      expect(await runs.advance(id)).toEqual({ started: [], wake: [] });
    });

    it("compares only with runs that say how good the agent was", async () => {
      const definition = dataset("compared", [simple("a")]);
      const first = await start(definition);
      await answer(first.started[0]!, "yes");
      const stopped = await start(definition);
      await runs.cancel(stopped.id);
      const draft = await start(definition, true);
      await answer(draft.started[0]!, "no");
      const broken = await start(definition);
      const error = { code: "model_error", message: "Quota exceeded" };
      await store.finishExecution(broken.started[0]!, { type: "agent.failed", data: { error } });
      await runs.advanceAfter(broken.started[0]!);
      expect(await runs.get(broken.id)).toMatchObject({
        status: "completed",
        counts: { error: 1 },
      });
      const last = await start(definition);
      await answer(last.started[0]!, "no");
      const run = (await runs.get(last.id))!;
      expect((await runs.findBaseline(run))?.id).toBe(first.id);
      expect(await runs.findBaseline((await runs.get(first.id))!)).toBeNull();
      expect(await runs.list({ datasetId: "compared" })).toHaveLength(5);
    });

    it("knows nothing about other ids", async () => {
      for (const id of [randomUUID(), "nonsense"]) {
        expect(await runs.get(id)).toBeNull();
        expect(await runs.advance(id)).toEqual({ started: [], wake: [] });
        expect(await runs.cancel(id)).toEqual({ started: [], wake: [] });
      }
    });

    it("can be left out of lists of executions", async () => {
      const { id, started } = await start(dataset("listed", [simple("a")]));
      const listed = async (unattended: boolean) =>
        (await store.listExecutions({ unattended })).map((execution) => execution.id);
      expect(await listed(true)).toContain(started[0]);
      expect(await listed(false)).not.toContain(started[0]);
      await runs.cancel(id);
    });
  });
});
