import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { defineAgent } from "../agent.js";
import type { AgentDefinition } from "../agent.js";
import type {
  Attempt,
  AttemptEventDraft,
  AttemptWork,
  TerminalEventDraft,
  ToolWork,
} from "../attempts.js";
import {
  ApprovalClosedError,
  ApprovalNotFoundError,
  AttemptSupersededError,
  ExecutionEndedError,
  ExecutionNotFoundError,
  InvalidExecutionTransitionError,
} from "../errors.js";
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
const completed: TerminalEventDraft = {
  type: "agent.completed",
  data: { text: "4", finishReason: "stop" },
};
const call = { step: 1, toolCallId: "call-1", toolName: "calculator" };
const timestamp = "2026-01-01T00:00:00.000Z";

/** Starts work that is expected to be allowed to run. */
async function start(store: ExecutionStore, id: string, work: AttemptWork): Promise<Attempt> {
  const result = await store.startAttempt(id, work);
  assert.ok(result.status === "started");
  return result.attempt;
}

const modelWork = (step: number): AttemptWork => ({ type: "model", step });
const toolWork = (toolCallId = "call-1", step = 1): ToolWork => ({
  type: "tool",
  step,
  toolCallId,
  toolName: "calculator",
  input: { expression: "2+2" },
});
const delta = (step: number, text: string): AttemptEventDraft => ({
  type: "agent.output.delta",
  data: { step, text },
  timestamp,
});
const stepCompleted = (step: number, text: string): AttemptEventDraft => ({
  type: "agent.step.completed",
  data: {
    step,
    text,
    finishReason: "stop",
    usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
  },
  timestamp,
});
const toolCompleted = ({ step, toolCallId, toolName }: ToolWork): AttemptEventDraft => ({
  type: "tool.call.completed",
  data: { step, toolCallId, toolName, output: { result: 4 } },
  timestamp,
});

/** Each event as its type, with the attempt when it is not the first. Checks the numbering. */
async function history(store: ExecutionStore, id: string): Promise<string[]> {
  const events = await store.listEvents(id);
  assert.deepEqual(
    events.map(({ sequence }) => sequence),
    events.map((_, index) => index + 1),
  );
  assert.equal((await store.getExecution(id))?.lastSequence, events.length);
  return events.map(({ type, data }) =>
    "attempt" in data && data.attempt !== undefined ? `${type} #${data.attempt}` : type,
  );
}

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
    name: "runs an earlier agent version again without adding one",
    async run(store) {
      const first = testAgent("First");
      const second = { ...first, instructions: "Second" };
      await createExecution(store, first);
      await createExecution(store, second);
      const create = (agent: AgentDefinition, agentVersion: number) =>
        store.createExecution({
          id: randomUUID(),
          agent,
          agentVersion,
          input: { prompt: "Hi" },
          metadata: {},
        });

      assert.equal((await create(first, 1)).agentVersion, 1);
      await assert.rejects(create(first, 2));
      await assert.rejects(create(first, 9));
      assert.equal((await createExecution(store, second)).agentVersion, 2);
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
  {
    name: "records a run through attempts",
    async run(store) {
      const { id, agent } = await createExecution(store);

      const model = await start(store, id, modelWork(1));
      assert.equal(model.number, 1);
      const [first] = await store.appendToAttempt(model, [delta(1, "4"), stepCompleted(1, "4")]);
      const tool = await start(store, id, toolWork());
      await store.appendToAttempt(tool, [toolCompleted(toolWork())]);
      const record = await store.finishExecution(id, completed);

      assert.equal(record.status, "completed");
      assert.deepEqual(record.output, completed.data);
      assert.ok(record.startedAt && record.completedAt);
      assert.deepEqual(await store.getExecution(id), record);
      assert.deepEqual(await history(store, id), [
        "execution.started",
        "agent.step.started",
        "agent.output.delta",
        "agent.step.completed",
        "tool.call.started",
        "tool.call.completed",
        "agent.completed",
      ]);
      const events = await store.listEvents(id);
      assert.deepEqual(events[0]?.data, { model: agent.model });
      assert.deepEqual(events[2], first);
      const [invocation] = await store.listToolInvocations(id);
      assert.equal(invocation?.status, "completed");
      assert.equal(invocation.attempts, 1);
      assert.deepEqual(invocation.output, { result: 4 });
    },
  },
  {
    name: "replaces an interrupted model call and refuses its late events",
    async run(store) {
      const { id } = await createExecution(store);
      const old = await start(store, id, modelWork(1));
      await store.appendToAttempt(old, [delta(1, "The answer")]);

      const replacement = await start(store, id, modelWork(1));
      assert.equal(replacement.number, 2);
      await assert.rejects(store.appendToAttempt(old, [delta(1, " is 5")]), AttemptSupersededError);
      await store.appendToAttempt(replacement, [stepCompleted(1, "4")]);

      assert.deepEqual(await history(store, id), [
        "execution.started",
        "agent.step.started",
        "agent.output.delta",
        "agent.step.started #2",
        "agent.step.completed",
      ]);
      assert.deepEqual((await store.getExecution(id))?.currentStep, { step: 1, attempt: 2 });
    },
  },
  {
    name: "counts the usage of a model call that finished twice",
    async run(store) {
      const { id } = await createExecution(store);
      for (const text of ["4", "Four"]) {
        const attempt = await start(store, id, modelWork(1));
        await store.appendToAttempt(attempt, [stepCompleted(1, text)]);
      }

      const record = await store.getExecution(id);
      assert.deepEqual(record?.usage, { inputTokens: 20, outputTokens: 10, totalTokens: 30 });
    },
  },
  {
    name: "replaces an interrupted tool call and refuses its late result",
    async run(store) {
      const { id } = await createExecution(store);
      await start(store, id, modelWork(1));
      const old = await start(store, id, toolWork());

      const replacement = await start(store, id, toolWork());
      assert.equal(replacement.number, 2);
      await assert.rejects(
        store.appendToAttempt(old, [toolCompleted(toolWork())]),
        AttemptSupersededError,
      );
      const [running, ...others] = await store.listToolInvocations(id);
      assert.equal(others.length, 0);
      assert.equal(running?.status, "running");
      assert.equal(running.attempts, 2);

      await store.appendToAttempt(replacement, [toolCompleted(toolWork())]);
      assert.equal((await store.listToolInvocations(id))[0]?.status, "completed");
      assert.deepEqual((await history(store, id)).slice(2), [
        "tool.call.started",
        "tool.call.started #2",
        "tool.call.completed",
      ]);
    },
  },
  {
    name: "returns the recorded result of a finished tool call instead of starting it again",
    async run(store) {
      const { id } = await createExecution(store);
      await start(store, id, modelWork(1));
      const succeeded = await start(store, id, toolWork("a"));
      await store.appendToAttempt(succeeded, [toolCompleted(toolWork("a"))]);
      const failed = await start(store, id, toolWork("b"));
      const error = { code: "tool_error", message: "Boom" };
      const { step, toolCallId, toolName } = toolWork("b");
      await store.appendToAttempt(failed, [
        { type: "tool.call.failed", data: { step, toolCallId, toolName, error }, timestamp },
      ]);
      const before = await history(store, id);

      const again = [
        await store.startAttempt(id, toolWork("a")),
        await store.startAttempt(id, toolWork("b")),
      ];

      assert.deepEqual(
        again.map((result) => result.status === "finished" && result.invocation),
        await store.listToolInvocations(id),
      );
      assert.deepEqual(await history(store, id), before);
      await assert.rejects(
        store.appendToAttempt(succeeded, [toolCompleted(toolWork("a"))]),
        AttemptSupersededError,
      );
    },
  },
  {
    name: "refuses work on a step that is over or has not been reached",
    async run(store) {
      const { id } = await createExecution(store);
      await assert.rejects(store.startAttempt(id, toolWork()), InvalidExecutionTransitionError);
      await assert.rejects(store.startAttempt(id, modelWork(2)), InvalidExecutionTransitionError);
      assert.deepEqual(await history(store, id), []);

      const model = await start(store, id, modelWork(1));
      const tool = await start(store, id, toolWork());
      await start(store, id, modelWork(2));

      await assert.rejects(store.startAttempt(id, modelWork(1)), AttemptSupersededError);
      await assert.rejects(store.startAttempt(id, toolWork()), AttemptSupersededError);
      await assert.rejects(
        store.appendToAttempt(model, [delta(1, "late")]),
        AttemptSupersededError,
      );
      await assert.rejects(
        store.appendToAttempt(tool, [toolCompleted(toolWork())]),
        AttemptSupersededError,
      );
    },
  },
  {
    name: "refuses a batch with another attempt's events and keeps none of it",
    async run(store) {
      const { id } = await createExecution(store);
      const model = await start(store, id, modelWork(1));
      const tool = await start(store, id, toolWork("a"));
      await start(store, id, toolWork("b"));
      const before = await history(store, id);

      for (const [attempt, events] of [
        [model, [delta(1, "ok"), delta(2, "wrong step")]],
        [model, [delta(1, "ok"), toolCompleted(toolWork("a"))]],
        [tool, [toolCompleted(toolWork("b"))]],
        [tool, [delta(1, "not a tool event")]],
      ] as const) {
        await assert.rejects(
          store.appendToAttempt(attempt, events),
          InvalidExecutionTransitionError,
        );
      }
      assert.deepEqual(await history(store, id), before);
    },
  },
  {
    name: "refuses attempts once the execution has ended",
    async run(store) {
      const { id } = await createExecution(store);
      const model = await start(store, id, modelWork(1));
      const tool = await start(store, id, toolWork());
      const cancelled = await store.finishExecution(id, {
        type: "execution.cancelled",
        data: { reason: "Stopped" },
      });

      await assert.rejects(store.startAttempt(id, modelWork(2)), ExecutionEndedError);
      await assert.rejects(store.startAttempt(id, toolWork()), ExecutionEndedError);
      await assert.rejects(store.appendToAttempt(model, [delta(1, "late")]), ExecutionEndedError);
      await assert.rejects(
        store.appendToAttempt(tool, [toolCompleted(toolWork())]),
        ExecutionEndedError,
      );

      assert.deepEqual(await store.finishExecution(id, completed), cancelled);
      assert.equal((await store.listToolInvocations(id))[0]?.status, "interrupted");
      assert.equal((await history(store, id)).at(-1), "execution.cancelled");
    },
  },
  {
    name: "cancels an execution that is still queued",
    async run(store) {
      const { id } = await createExecution(store);
      const record = await store.finishExecution(id, {
        type: "execution.cancelled",
        data: { reason: "Stopped" },
      });
      assert.equal(record.status, "cancelled");
      await assert.rejects(store.startAttempt(id, modelWork(1)), ExecutionEndedError);
      assert.deepEqual(await history(store, id), ["execution.cancelled"]);
    },
  },
  {
    name: "lets only the latest of several competing attempts write",
    async run(store) {
      const { id } = await createExecution(store);
      const attempts = await Promise.all(
        Array.from({ length: 5 }, () => start(store, id, modelWork(1))),
      );
      assert.deepEqual(attempts.map(({ number }) => number).sort(), [1, 2, 3, 4, 5]);

      const writes = await Promise.allSettled(
        attempts.map((attempt) => store.appendToAttempt(attempt, [stepCompleted(1, "4")])),
      );
      assert.deepEqual(
        writes.map(({ status }) => status),
        attempts.map(({ number }) => (number === 5 ? "fulfilled" : "rejected")),
      );
      assert.equal((await history(store, id)).length, 1 + 5 + 1);
    },
  },
  {
    name: "keeps the history in order when tools run in parallel",
    async run(store) {
      const { id } = await createExecution(store);
      await start(store, id, modelWork(1));
      const calls = Array.from({ length: 8 }, (_, index) => toolWork(`call-${index}`));
      await Promise.all(
        calls.map(async (work) => {
          const attempt = await start(store, id, work);
          await store.appendToAttempt(attempt, [toolCompleted(work)]);
        }),
      );

      assert.equal((await history(store, id)).length, 2 + 2 * calls.length);
      const invocations = await store.listToolInvocations(id);
      assert.equal(invocations.length, calls.length);
      assert.ok(invocations.every(({ status }) => status === "completed"));
    },
  },
  {
    name: "ends an execution once when it finishes and is cancelled at the same time",
    async run(store) {
      const { id } = await createExecution(store);
      await start(store, id, modelWork(1));
      const [finished, cancelled] = await Promise.all([
        store.finishExecution(id, completed),
        store.finishExecution(id, { type: "execution.cancelled", data: { reason: "Stopped" } }),
      ]);

      assert.deepEqual(finished, cancelled);
      assert.equal((await history(store, id)).length, 3);
    },
  },
  {
    name: "lists durable executions that have been silent for a while",
    async run(store) {
      const create = async (durable: boolean) => {
        const execution = { agent: testAgent(), input: { prompt: "Hello" }, metadata: {}, durable };
        return (await store.createExecution({ id: randomUUID(), ...execution })).id;
      };
      const [queued, running, ended] = [await create(true), await create(true), await create(true)];
      const direct = await create(false);
      await start(store, running, modelWork(1));
      await start(store, ended, modelWork(1));
      await store.finishExecution(ended, completed);
      const listed = async (since: number) => {
        const stalled = await store.listStalledExecutions(new Date(since));
        return stalled.filter(({ id }) => [queued, running, ended, direct].includes(id));
      };

      assert.equal((await store.getExecution(queued))?.durable, true);
      assert.equal((await store.getExecution(direct))?.durable, false);
      assert.deepEqual(await listed(Date.now() - 60_000), []);
      assert.deepEqual(await listed(Date.now() + 60_000), [
        { id: queued, status: "queued", lastEvent: null },
        { id: running, status: "running", lastEvent: "agent.step.started" },
      ]);

      // Only the latest event counts, however old the execution is.
      const attempt = await start(store, queued, modelWork(1));
      const timestamp = new Date(Date.now() + 120_000).toISOString();
      await store.appendToAttempt(attempt, [{ ...stepCompleted(1, "4"), timestamp }]);
      assert.deepEqual(await listed(Date.now() + 60_000), [
        { id: running, status: "running", lastEvent: "agent.step.started" },
      ]);
    },
  },
  {
    name: "refuses attempts at unknown executions",
    async run(store) {
      const id = randomUUID();
      const attempt = { executionId: id, work: modelWork(1), number: 1 };
      await assert.rejects(store.startAttempt(id, modelWork(1)), ExecutionNotFoundError);
      await assert.rejects(store.appendToAttempt(attempt, []), ExecutionNotFoundError);
      await assert.rejects(store.finishExecution(id, completed), ExecutionNotFoundError);
    },
  },
  {
    name: "waits for a person to decide about each tool call",
    async run(store) {
      const { id } = await createExecution(store);
      await start(store, id, modelWork(1));
      const calls = ["call-1", "call-2"].map((toolCallId) => {
        const { toolName, input } = toolWork(toolCallId);
        return { toolCallId, toolName, input };
      });
      const [first, second] = await store.requestApprovals(id, 1, calls);
      assert.ok(first && second);
      assert.equal(first.status, "pending");
      // Asking again, as after a crash, must not ask the person twice.
      assert.equal((await store.requestApprovals(id, 1, calls)).length, 2);
      assert.equal((await store.getExecution(id))?.status, "waiting");
      assert.equal((await store.getExecution(id))?.pendingApprovals, 2);
      await assert.rejects(store.startAttempt(id, toolWork()), InvalidExecutionTransitionError);

      const approved = await store.decideApproval(first.id, { approved: true, decidedBy: "Ada" });
      assert.equal(approved.status, "approved");
      assert.equal(approved.decidedBy, "Ada");
      assert.ok(approved.decidedAt);
      assert.equal((await store.getExecution(id))?.status, "waiting");
      await assert.rejects(
        store.decideApproval(first.id, { approved: false }),
        ApprovalClosedError,
      );
      await store.decideApproval(second.id, { approved: false, reason: "Too risky" });
      assert.equal((await store.getExecution(id))?.status, "running");
      const rejected = await store.getApproval(second.id);
      assert.equal(rejected?.status, "rejected");
      assert.equal(rejected.reason, "Too risky");

      await start(store, id, toolWork());
      assert.deepEqual(await history(store, id), [
        "execution.started",
        "agent.step.started",
        "tool.approval.requested",
        "tool.approval.requested",
        "tool.approval.resolved",
        "tool.approval.resolved",
        "tool.call.started",
      ]);
    },
  },
  {
    name: "accepts only one of two decisions made at the same time",
    async run(store) {
      const { id } = await createExecution(store);
      await start(store, id, modelWork(1));
      const { toolCallId, toolName, input } = toolWork();
      const [approval] = await store.requestApprovals(id, 1, [{ toolCallId, toolName, input }]);
      const results = await Promise.allSettled(
        [true, false].map((approved) => store.decideApproval(approval!.id, { approved })),
      );
      assert.deepEqual(results.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
      assert.equal((await store.getExecution(id))?.pendingApprovals, 0);
    },
  },
  {
    name: "closes approvals when the execution ends",
    async run(store) {
      const { id } = await createExecution(store);
      await start(store, id, modelWork(1));
      const { toolCallId, toolName, input } = toolWork();
      const calls = [{ toolCallId, toolName, input }];
      const [approval] = await store.requestApprovals(id, 1, calls);
      assert.deepEqual(
        (await store.listApprovals({ executionId: id, status: "pending" })).map((a) => a.id),
        [approval!.id],
      );
      await store.finishExecution(id, {
        type: "execution.cancelled",
        data: { reason: "Stopped" },
      });
      assert.equal((await store.getApproval(approval!.id))?.status, "expired");
      await assert.rejects(
        store.decideApproval(approval!.id, { approved: true }),
        ApprovalClosedError,
      );
      await assert.rejects(store.requestApprovals(id, 1, calls), ExecutionEndedError);
      await assert.rejects(
        store.decideApproval(randomUUID(), { approved: true }),
        ApprovalNotFoundError,
      );
    },
  },
];
