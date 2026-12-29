import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { defineAgent } from "../agent.js";
import type { AgentDefinition } from "../agent.js";
import { ExecutionNotFoundError, InvalidExecutionTransitionError } from "../errors.js";
import type { ExecutionEvent, ExecutionEventDraft } from "../execution.js";
import type { ExecutionStore } from "../store.js";

export interface StoreContractCase {
  name: string;
  run: (store: ExecutionStore) => Promise<void>;
}

/** An agent with an unused id, so contract cases can share one database. */
function testAgent(instructions = "Be helpful."): AgentDefinition {
  return defineAgent({
    id: `agent-${randomUUID()}`,
    name: "Test agent",
    model: { provider: "test", modelId: "test-model", settings: { temperature: 0 } },
    instructions,
    tools: ["calculator"],
  });
}

async function createExecution(store: ExecutionStore, agent = testAgent()) {
  return store.createExecution({
    id: randomUUID(),
    agent,
    input: { prompt: "Hello" },
    metadata: { source: "test" },
  });
}

/** Turns drafts into consecutive events. */
function eventsFor(executionId: string, drafts: ExecutionEventDraft[], after = 0) {
  return drafts.map((draft, index): ExecutionEvent => ({
    ...draft,
    id: randomUUID(),
    executionId,
    sequence: after + index + 1,
    timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, after + index)).toISOString(),
  }));
}

const started: ExecutionEventDraft = {
  type: "execution.started",
  data: { model: { provider: "test", modelId: "test-model" } },
};
const completed: ExecutionEventDraft = {
  type: "agent.completed",
  data: { text: "4", finishReason: "stop" },
};
const call = { step: 1, toolCallId: "call-1", toolName: "calculator" };

/** Behaviour every ExecutionStore must have. Run each case against a store implementation. */
export const executionStoreContract: StoreContractCase[] = [
  {
    name: "creates a queued execution",
    async run(store) {
      const agent = testAgent();
      const created = await createExecution(store, agent);

      assert.equal(created.status, "queued");
      assert.equal(created.agentId, agent.id);
      assert.equal(created.agentVersion, 1);
      assert.deepEqual(created.agent, agent);
      assert.deepEqual(created.metadata, { source: "test" });
      assert.equal(created.lastSequence, 0);
      assert.deepEqual(await store.getExecution(created.id), created);
    },
  },
  {
    name: "creates an agent version only when the definition changes",
    async run(store) {
      const first = testAgent("First");
      const second = { ...first, instructions: "Second" };

      const versions: number[] = [];
      for (const agent of [first, first, second, first]) {
        versions.push((await createExecution(store, agent)).agentVersion);
      }

      assert.deepEqual(versions, [1, 1, 2, 3]);
    },
  },
  {
    name: "numbers versions correctly when executions are created concurrently",
    async run(store) {
      const base = testAgent();
      const created = await Promise.all(
        Array.from({ length: 5 }, (_, index) =>
          createExecution(store, { ...base, instructions: `Version ${index}` }),
        ),
      );

      assert.deepEqual(created.map((execution) => execution.agentVersion).sort(), [1, 2, 3, 4, 5]);
    },
  },
  {
    name: "records a full execution",
    async run(store) {
      const { id } = await createExecution(store);
      const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 };
      const events = eventsFor(id, [
        started,
        { type: "agent.step.started", data: { step: 1 } },
        { type: "tool.call.started", data: { ...call, input: { expression: "2+2" } } },
        { type: "tool.call.completed", data: { ...call, output: { result: 4 } } },
        {
          type: "agent.step.completed",
          data: { step: 1, text: "", finishReason: "tool-calls", usage },
        },
        { type: "agent.step.started", data: { step: 2 } },
        { type: "agent.output.delta", data: { step: 2, text: "4" } },
        {
          type: "agent.step.completed",
          data: { step: 2, text: "4", finishReason: "stop", usage },
        },
        completed,
      ]);

      await store.appendEvents(id, events.slice(0, 4));
      const record = await store.appendEvents(id, events.slice(4));

      assert.equal(record.status, "completed");
      assert.deepEqual(record.output, { text: "4", finishReason: "stop" });
      assert.deepEqual(record.usage, { inputTokens: 20, outputTokens: 10, totalTokens: 30 });
      assert.equal(record.startedAt?.toISOString(), events[0]?.timestamp);
      assert.equal(record.completedAt?.toISOString(), events.at(-1)?.timestamp);
      assert.deepEqual(await store.getExecution(id), record);
      assert.deepEqual(await store.listEvents(id), events);
      assert.deepEqual(await store.listEvents(id, { afterSequence: 7 }), events.slice(7));

      const [invocation, ...others] = await store.listToolInvocations(id);
      assert.equal(others.length, 0);
      assert.equal(invocation?.status, "completed");
      assert.deepEqual(invocation.input, { expression: "2+2" });
      assert.deepEqual(invocation.output, { result: 4 });
    },
  },
  {
    name: "keeps tool calls apart when a provider reuses call ids between steps",
    async run(store) {
      const { id } = await createExecution(store);
      const error = { code: "tool_error", message: "Boom" };
      await store.appendEvents(
        id,
        eventsFor(id, [
          started,
          { type: "tool.call.started", data: { ...call, input: 1 } },
          { type: "tool.call.completed", data: { ...call, output: null } },
          { type: "tool.call.started", data: { ...call, step: 2, input: 2 } },
          { type: "tool.call.failed", data: { ...call, step: 2, error } },
        ]),
      );

      const invocations = await store.listToolInvocations(id);
      assert.deepEqual(
        invocations.map(({ step, status, input, error }) => ({ step, status, input, error })),
        [
          { step: 1, status: "completed", input: 1, error: null },
          { step: 2, status: "failed", input: 2, error },
        ],
      );
    },
  },
  {
    name: "marks unfinished tool calls as interrupted when the execution ends",
    async run(store) {
      const { id } = await createExecution(store);
      const record = await store.appendEvents(
        id,
        eventsFor(id, [
          started,
          { type: "tool.call.started", data: { ...call, input: null } },
          { type: "execution.cancelled", data: { reason: "Stopped" } },
        ]),
      );

      assert.equal(record.status, "cancelled");
      const [invocation] = await store.listToolInvocations(id);
      assert.equal(invocation?.status, "interrupted");
      assert.deepEqual(invocation.completedAt, record.completedAt);
    },
  },
  {
    name: "rejects a batch with a gap and keeps none of it",
    async run(store) {
      const { id } = await createExecution(store);
      const [first] = eventsFor(id, [started]);
      const [late] = eventsFor(id, [completed], 2);
      assert.ok(first && late);

      await assert.rejects(store.appendEvents(id, [first, late]), InvalidExecutionTransitionError);

      assert.equal((await store.getExecution(id))?.status, "queued");
      assert.deepEqual(await store.listEvents(id), []);
    },
  },
  {
    name: "rejects events after the execution has ended",
    async run(store) {
      const { id } = await createExecution(store);
      await store.appendEvents(id, eventsFor(id, [started, completed]));

      await assert.rejects(
        store.appendEvents(id, eventsFor(id, [completed], 2)),
        InvalidExecutionTransitionError,
      );
    },
  },
  {
    name: "handles unknown executions",
    async run(store) {
      const id = randomUUID();
      await assert.rejects(
        store.appendEvents(id, eventsFor(id, [started])),
        ExecutionNotFoundError,
      );
      assert.equal(await store.getExecution(id), null);
      assert.equal(await store.getExecution("not-a-uuid"), null);
      assert.deepEqual(await store.listEvents(id), []);
      assert.deepEqual(await store.listToolInvocations(id), []);
    },
  },
  {
    name: "lists executions newest first, with filters",
    async run(store) {
      const agent = testAgent();
      const first = await createExecution(store, agent);
      await new Promise((resolve) => setTimeout(resolve, 5));
      const second = await createExecution(store, agent);
      await store.appendEvents(first.id, eventsFor(first.id, [started]));

      const ids = async (filter: Parameters<ExecutionStore["listExecutions"]>[0]) =>
        (await store.listExecutions({ agentId: agent.id, ...filter })).map(({ id }) => id);

      assert.deepEqual(await ids({}), [second.id, first.id]);
      assert.deepEqual(await ids({ limit: 1 }), [second.id]);
      assert.deepEqual(await ids({ status: "running" }), [first.id]);
    },
  },
];
