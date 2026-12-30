import { randomUUID } from "node:crypto";
import {
  AttemptSupersededError,
  BudgetExhaustedError,
  defineAgent,
  InMemoryExecutionStore,
} from "@agentweave/agent-core";
import type {
  AgentDefinitionInput,
  BudgetGuard,
  BudgetRecord,
  ExecutionEvent,
  ToolWork,
} from "@agentweave/agent-core";
import { createDefaultProviderRegistry, UnknownProviderError } from "@agentweave/providers";
import {
  calculatorTool,
  defineTool,
  ToolRegistry,
  UnknownToolError,
} from "@agentweave/tool-registry";
import type { ToolContext } from "@agentweave/tool-registry";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { runDurableLoop } from "../src/durable/loop.js";
import { DurableRuntime, DurableSteps, followExecution, reconcile } from "../src/index.js";
import type { RunQueue } from "../src/index.js";
import { mockModel, providersFor, text, toolCall } from "./mock-model.js";

const agent: AgentDefinitionInput = {
  id: "test-agent",
  name: "Test Agent",
  model: { provider: "mock", modelId: "mock-model" },
  instructions: "Be helpful.",
  tools: ["calculator"],
};
const input = { prompt: "What is 6 * 7?" };
const sum = { expression: "6 * 7" };

const neverWait = async () => {
  throw new Error("Nothing to wait for");
};

/** Runs the loop in this process, where the worker would run it through the Workflow SDK. */
function setup(model: MockLanguageModelV4, tools = new ToolRegistry().register(calculatorTool)) {
  const store = new InMemoryExecutionStore();
  const options = { store, tools, providers: providersFor(model) };
  let woken = Promise.withResolvers<void>();
  const waitUntilWoken = async () => {
    await woken.promise;
    woken = Promise.withResolvers<void>();
  };
  const steps = new DurableSteps(options);
  const startRun = vi.fn(async (id: string) => void runDurableLoop(id, steps, waitUntilWoken));
  const wakeRun = vi.fn(async () => woken.resolve());
  const runtime = new DurableRuntime({ ...options, startRun, wakeRun });
  return { store, steps, runtime, startRun, wakeRun };
}

function testTool(execute: (input: unknown, context: ToolContext) => unknown, retry = false) {
  return defineTool({
    name: "effect",
    description: "Has an effect",
    inputSchema: z.object({}),
    ...(retry && { onInterrupted: "retry" as const }),
    execute,
  });
}

/** An execution whose tool call was started by a process that then died, `times` times. */
async function interrupted(tool: ReturnType<typeof testTool>, times = 1) {
  const context = setup(mockModel(), new ToolRegistry().register(tool));
  const { id } = await context.store.createExecution({
    id: randomUUID(),
    agent: defineAgent({ ...agent, tools: ["effect"] }),
    input,
    metadata: {},
  });
  await context.store.startAttempt(id, { type: "model", step: 1 });
  const call = { toolCallId: "call-1", toolName: "effect", input: {} };
  const work: ToolWork = { type: "tool", step: 1, ...call };
  for (let i = 0; i < times; i++) await context.store.startAttempt(id, work);
  return {
    ...context,
    id,
    work,
    call: (limitMs = 1000) => context.steps.callTool(id, 1, call, limitMs),
  };
}

async function collect(events: AsyncIterable<ExecutionEvent>) {
  const collected: ExecutionEvent[] = [];
  for await (const event of events) collected.push(event);
  return collected;
}

describe("a durable run", () => {
  it("runs tools and returns the model's final answer", async () => {
    const model = mockModel(toolCall("calculator", sum), text(["It is ", "42"]));
    const { runtime, store } = setup(model);

    const { executionId, events, result } = await runtime.stream({ agent, input });
    const seen = await collect(events);

    expect(await result).toMatchObject({
      status: "completed",
      output: { text: "It is 42", finishReason: "stop" },
      usage: { totalTokens: 30 },
    });
    expect(seen).toEqual(await store.listEvents(executionId));
    const types = seen.map(({ type }) => type);
    expect(types.filter((type, i) => type !== types[i - 1])).toEqual([
      "execution.started",
      "agent.step.started",
      "agent.step.completed",
      "tool.call.started",
      "tool.call.completed",
      "agent.step.started",
      "agent.output.delta",
      "agent.step.completed",
      "agent.completed",
    ]);
    const prompt = model.doStreamCalls[1]?.prompt;
    expect(prompt?.map(({ role }) => role)).toEqual(["system", "user", "assistant", "tool"]);
    expect(JSON.stringify(prompt)).toContain('"value":{"result":42}');
  });

  it("gives the model the same tool descriptions as ToolLoopRuntime", async () => {
    const { ToolLoopRuntime } = await import("../src/index.js");
    const [durable, direct] = [mockModel(text(["Hi"])), mockModel(text(["Hi"]))];
    const tools = new ToolRegistry().register(calculatorTool);
    await setup(durable).runtime.execute({ agent, input });
    const store = new InMemoryExecutionStore();
    await new ToolLoopRuntime({ store, tools, providers: providersFor(direct) }).execute({
      agent,
      input,
    });
    expect(durable.doStreamCalls[0]?.tools).toEqual(direct.doStreamCalls[0]?.tools);
  });

  it.each([
    ["has no such tool", "missing", {}, "no tool named"],
    ["gets the wrong input", "calculator", { expression: 1 }, "Invalid input"],
    ["gets an error from the tool", "calculator", { expression: "1 / 0" }, "divide by zero"],
  ])("lets the model recover when it %s", async (_, name, toolInput, message) => {
    const model = mockModel(toolCall(name, toolInput), text(["Sorry"]));
    const { runtime, store } = setup(model);
    const result = await runtime.execute({ agent, input });

    expect(result).toMatchObject({ status: "completed", output: { text: "Sorry" } });
    const [call] = await store.listToolInvocations(result.id);
    expect(call).toMatchObject({
      status: "failed",
      input: toolInput,
      error: { code: "tool_error" },
    });
    expect(call?.error?.message).toContain(message);
    const prompt = model.doStreamCalls[1]?.prompt;
    expect(prompt?.map(({ role }) => role)).toEqual(["system", "user", "assistant", "tool"]);
    expect(JSON.stringify(prompt?.at(-1))).toContain(message);
  });

  it("fails when the model fails, or uses up the steps", async () => {
    const broken = new MockLanguageModelV4({
      doStream: () => Promise.reject(new Error("Invalid API key")),
    });
    expect(await setup(broken).runtime.execute({ agent, input })).toMatchObject({
      status: "failed",
      error: { code: "model_error", message: "Invalid API key" },
    });

    const step = toolCall("calculator", sum);
    const { runtime } = setup(mockModel(step, step, step));
    const limited = { ...agent, execution: { maxSteps: 2 } };
    expect(await runtime.execute({ agent: limited, input })).toMatchObject({
      status: "failed",
      error: { code: "max_steps_exceeded" },
    });
  });

  it("stops at the time limit, even if the model or tool ignores the signal", async () => {
    const limited = { ...agent, tools: ["effect"], execution: { timeoutMs: 50 } };
    const tools = new ToolRegistry().register(testTool(() => new Promise(() => {})));
    const hanging = new MockLanguageModelV4({
      doStream: { stream: new ReadableStream({ start() {} }) },
    });
    for (const model of [hanging, mockModel(toolCall("effect", {}))]) {
      const result = await setup(model, tools).runtime.execute({ agent: limited, input });
      expect(result).toMatchObject({ status: "failed", error: { code: "timeout" } });
    }
  });

  it("counts working time against the limit, and parallel tools once", async () => {
    const remaining: number[] = [];
    let step = 0;
    const finish = vi.fn(async () => {});
    const call = { toolCallId: "a", toolName: "t", input: {} };
    await runDurableLoop(
      "id",
      {
        load: async () => ({ prompt: "Hi", maxSteps: 9, timeoutMs: 100 }),
        requestApprovals: async () => ({ status: "done", pending: false }),
        callModel: async (_id, _step, _messages, ms) => {
          remaining.push(ms);
          step++;
          return {
            status: "done",
            messages: [],
            toolCalls: [call, { ...call, toolCallId: "b" }],
            text: "",
            finishReason: "tool-calls",
            durationMs: 10,
          };
        },
        callTool: async () => ({ status: "done", output: null, isError: false, durationMs: 30 }),
        finish,
      },
      neverWait,
    );
    expect(remaining).toEqual([100, 60, 20]);
    expect(step).toBe(3);
    expect(finish).toHaveBeenCalledExactlyOnceWith("id", {
      type: "agent.failed",
      data: { error: expect.objectContaining({ code: "timeout" }) as unknown },
    });
  });

  it("stops without another event when it is cancelled", async () => {
    let release = () => {};
    const running = new Promise<void>((resolve) => (release = resolve));
    const tool = testTool(() => running);
    const model = mockModel(toolCall("effect", {}), text(["Never"]));
    const { runtime, store } = setup(model, new ToolRegistry().register(tool));
    const { executionId, events, result } = await runtime.stream({
      agent: { ...agent, tools: ["effect"] },
      input,
    });
    for await (const { type } of events) if (type === "tool.call.started") break;

    await runtime.cancel(executionId, "No longer needed");
    release();
    expect((await result).status).toBe("cancelled");
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(model.doStreamCalls).toHaveLength(1);
    expect((await store.listEvents(executionId)).at(-1)).toMatchObject({
      type: "execution.cancelled",
      data: { reason: "No longer needed" },
    });
    expect(await store.listToolInvocations(executionId)).toMatchObject([{ status: "interrupted" }]);
  });
});

describe("DurableSteps after a crash", () => {
  it("reports an interrupted tool to the model instead of running it again", async () => {
    const execute = vi.fn();
    const { call, store, id } = await interrupted(testTool(execute));
    expect(await call()).toMatchObject({
      status: "done",
      isError: true,
      output: expect.stringContaining("may or may not have taken effect") as unknown,
    });
    expect(execute).not.toHaveBeenCalled();
    expect(await store.listToolInvocations(id)).toMatchObject([
      { status: "failed", attempts: 2, error: { code: "tool_interrupted" } },
    ]);
  });

  it("runs a tool again with the same key if it says that is safe", async () => {
    const keys: string[] = [];
    const tool = testTool((_, { idempotencyKey }) => keys.push(idempotencyKey), true);
    const { call, id } = await interrupted(tool);
    expect(await call()).toMatchObject({ status: "done", isError: false, output: 1 });
    expect(keys).toEqual([`${id}:1:call-1`]);
  });

  it("uses the recorded result of a tool that finished", async () => {
    const execute = vi.fn(() => "done");
    const { call } = await interrupted(testTool(execute, true));
    const first = await call();
    expect(await call()).toEqual({ ...first, durationMs: 0 });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("gives up on work that keeps being interrupted", async () => {
    const execute = vi.fn();
    const { call, steps, store, id } = await interrupted(testTool(execute, true), 4);
    const failure = { status: "failed", error: { code: "too_many_interruptions" } };
    expect(await call()).toMatchObject(failure);
    expect(execute).not.toHaveBeenCalled();

    for (let i = 0; i < 4; i++) await store.startAttempt(id, { type: "model", step: 2 });
    expect(await steps.callModel(id, 2, [], 1000)).toMatchObject(failure);
  });

  it("throws rather than report a result if another process has taken over", async () => {
    const { call, store, id, work } = await interrupted(
      testTool(async () => void (await store.startAttempt(id, work)), true),
    );
    await expect(call()).rejects.toThrow(AttemptSupersededError);
  });

  it("starts a run once more without harm after it has ended", async () => {
    const { runtime, steps, store } = setup(mockModel(text(["Hi"])));
    const { id, lastSequence } = await runtime.execute({ agent, input });
    await runDurableLoop(id, steps, neverWait);
    expect((await store.getExecution(id))?.lastSequence).toBe(lastSequence);
  });
});

describe("DurableRuntime", () => {
  it("rejects invalid requests without recording an execution", async () => {
    const { runtime, store, startRun } = setup(mockModel());
    await expect(runtime.start({ agent, input: { prompt: "" } })).rejects.toThrow();
    await expect(runtime.start({ agent: { ...agent, tools: ["x"] }, input })).rejects.toThrow(
      UnknownToolError,
    );
    const model = { provider: "x", modelId: "y" };
    await expect(runtime.start({ agent: { ...agent, model }, input })).rejects.toThrow(
      UnknownProviderError,
    );
    expect(await store.listExecutions()).toEqual([]);
    expect(startRun).not.toHaveBeenCalled();
  });

  it("needs no API key to start a run, and reports a missing one as the run's error", async () => {
    const store = new InMemoryExecutionStore();
    const options = {
      store,
      tools: new ToolRegistry(),
      providers: createDefaultProviderRegistry({}),
    };
    const steps = new DurableSteps(options);
    const startRun = async (id: string) => void runDurableLoop(id, steps, neverWait);
    const model = { provider: "openai", modelId: "any" };
    const request = { agent: { ...agent, tools: [], model }, input };
    expect(await new DurableRuntime({ ...options, startRun }).execute(request)).toMatchObject({
      status: "failed",
      error: { code: "provider_not_configured" },
    });
  });

  it("records a failure when the run cannot be started", async () => {
    const { runtime, store, startRun } = setup(mockModel());
    startRun.mockRejectedValue(new Error("Queue is down"));
    await expect(runtime.start({ agent, input })).rejects.toThrow("Queue is down");
    expect(await store.listExecutions()).toMatchObject([
      { status: "failed", error: { code: "start_failed", message: "Queue is down" } },
    ]);
  });

  it("cancels through the caller's signal, including one that is already aborted", async () => {
    const { runtime, startRun } = setup(mockModel());
    startRun.mockResolvedValue(undefined);
    const abortSignal = AbortSignal.abort();
    expect((await runtime.execute({ agent, input, abortSignal })).status).toBe("cancelled");
  });

  it("lets a reader continue from the last event it saw", async () => {
    const { runtime, store } = setup(mockModel(text(["Hi"])));
    const { id } = await runtime.execute({ agent, input });
    const all = await store.listEvents(id);
    const rest = await collect(followExecution(store, id, { afterSequence: 2 }));
    expect(rest).toEqual(all.slice(2));
  });
});

describe("stopping cancelled work", () => {
  it.each(["model", "tool"])("aborts a %s call within about a second", async (kind) => {
    let signal: AbortSignal | undefined;
    const tool = testTool((_, { abortSignal }) => {
      signal = abortSignal;
      return new Promise(() => {});
    });
    const hanging = new MockLanguageModelV4({
      doStream: async ({ abortSignal }) => {
        signal = abortSignal;
        return { stream: new ReadableStream({ start() {} }) };
      },
    });
    const model = kind === "model" ? hanging : mockModel(toolCall("effect", {}));
    const { runtime, steps, store } = setup(model, new ToolRegistry().register(tool));
    const { id } = await store.createExecution({
      id: randomUUID(),
      agent: defineAgent({ ...agent, tools: ["effect"] }),
      input,
      metadata: {},
    });
    const run = runDurableLoop(id, steps, neverWait);
    await vi.waitFor(() => expect(signal).toBeDefined());
    expect(signal?.aborted).toBe(false);

    await runtime.cancel(id);
    const cancelledAt = Date.now();
    await run;
    expect(Date.now() - cancelledAt).toBeLessThan(1500);
    expect(signal?.aborted).toBe(true);
    expect((await store.listEvents(id)).at(-1)?.type).toBe("execution.cancelled");
  });

  it("keeps working when a check cannot reach the store", async () => {
    let release = () => {};
    const execute = vi.fn(() => new Promise<string>((resolve) => (release = () => resolve("ok"))));
    const { call, store } = await interrupted(testTool(execute, true));
    const result = call(10_000);
    await vi.waitFor(() => expect(execute).toHaveBeenCalled());
    const read = vi.spyOn(store, "getExecution").mockRejectedValue(new Error("Down"));
    // Two checks: the first failure must not end the checking either.
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2), { timeout: 4000 });
    release();
    expect(await result).toMatchObject({ status: "done", output: "ok" });
  });
});

describe("reconcile", () => {
  type State = Awaited<ReturnType<RunQueue["getRunState"]>>;

  async function reconciled(state: State, { running = false, durable = true } = {}) {
    const store = new InMemoryExecutionStore();
    const { id } = await store.createExecution({
      id: randomUUID(),
      agent: defineAgent(agent),
      input,
      metadata: {},
      durable,
    });
    if (running) await store.startAttempt(id, { type: "model", step: 1 });
    const queue = {
      startRun: vi.fn(async () => {}),
      wakeRun: vi.fn(async () => {}),
      getRunState: vi.fn(async () => state),
    };
    const onError = vi.fn();
    const options = { store, queue, intervalMs: -1000, onError };
    await reconcile(options);
    return { ...options, id, execution: await store.getExecution(id) };
  }

  it.each(["active", "missing"] as const)("starts a queued run again (%s)", async (state) => {
    const { queue, id, execution } = await reconciled(state);
    expect(queue.startRun).toHaveBeenCalledExactlyOnceWith(id);
    expect(execution?.status).toBe("queued");
  });

  it("leaves a run alone that is slow but active", async () => {
    const { queue, execution } = await reconciled("active", { running: true });
    expect(queue.startRun).not.toHaveBeenCalled();
    expect(execution?.status).toBe("running");
  });

  it.each([
    ["ended", true],
    ["missing", true],
    ["ended", false],
  ] as const)("fails an execution whose run is lost (%s, running: %s)", async (state, running) => {
    const { execution } = await reconciled(state, { running });
    expect(execution).toMatchObject({ status: "failed", error: { code: "durable_run_lost" } });
  });

  it("ignores executions that run in a process, and those with recent news", async () => {
    const direct = await reconciled("missing", { running: true, durable: false });
    expect(direct.execution?.status).toBe("running");

    const { store, queue, onError } = await reconciled("active", { running: true });
    queue.getRunState.mockClear();
    await reconcile({ store, queue, onError });
    expect(queue.getRunState).not.toHaveBeenCalled();
  });

  it("goes on with the others when one cannot be handled", async () => {
    const { store, queue, onError, intervalMs, id } = await reconciled("active");
    const second = await store.createExecution({
      id: randomUUID(),
      agent: defineAgent(agent),
      input,
      metadata: {},
      durable: true,
    });
    queue.startRun.mockClear();
    queue.startRun.mockRejectedValueOnce(new Error("Down"));
    await reconcile({ store, queue, onError, intervalMs });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(queue.startRun.mock.calls).toEqual([[id], [second.id]]);
  });
});

describe("followExecution", () => {
  it("stops when its signal is aborted, and leaves the execution alone", async () => {
    const store = new InMemoryExecutionStore();
    const { id } = await store.createExecution({
      id: randomUUID(),
      agent: defineAgent(agent),
      input,
      metadata: {},
    });
    await store.startAttempt(id, { type: "model", step: 1 });
    const controller = new AbortController();
    const reading = collect(followExecution(store, id, { abortSignal: controller.signal }));
    setTimeout(() => controller.abort(), 50);
    expect(await reading).toHaveLength(2);
    expect((await store.getExecution(id))?.status).toBe("running");
  });
});

describe("tool permissions", () => {
  const asking = { ...agent, permissions: { calculator: "ask" as const } };
  const pendingApproval = async (store: InMemoryExecutionStore) =>
    vi.waitFor(async () => {
      const [approval] = await store.listApprovals({ status: "pending" });
      if (!approval) throw new Error("Nothing waits yet");
      return approval;
    });

  it("waits for approval, without using up the time limit", async () => {
    const model = mockModel(toolCall("calculator", sum), text(["42"]));
    const { runtime, store } = setup(model);
    const { result } = await runtime.stream({
      agent: { ...asking, execution: { timeoutMs: 300 } },
      input,
    });
    const approval = await pendingApproval(store);
    expect(approval).toMatchObject({ toolName: "calculator", input: sum });
    expect(await store.listToolInvocations(approval.executionId)).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await runtime.decide(approval.id, { approved: true });
    expect(await result).toMatchObject({ status: "completed", output: { text: "42" } });
    const [call] = await store.listToolInvocations(approval.executionId);
    expect(call).toMatchObject({ status: "completed", output: { result: 42 } });
  });

  it("tells the model why a person refused, and does not run the tool", async () => {
    const execute = vi.fn();
    const model = mockModel(toolCall("effect", {}), text(["OK"]));
    const { runtime, store } = setup(model, new ToolRegistry().register(testTool(execute)));
    const { result } = await runtime.stream({
      agent: { ...agent, tools: ["effect"], permissions: { effect: "ask" } },
      input,
    });
    const { id } = await pendingApproval(store);
    await runtime.decide(id, { approved: false, reason: "Not on a Friday" });
    expect((await result).status).toBe("completed");
    expect(execute).not.toHaveBeenCalled();
    expect(JSON.stringify(model.doStreamCalls[1]?.prompt.at(-1))).toContain("Not on a Friday");
  });

  it("does not run a tool without the approval, whatever the loop does", async () => {
    const { store, steps } = setup(mockModel());
    const { id } = await store.createExecution({
      id: randomUUID(),
      agent: defineAgent(asking),
      input,
      metadata: {},
    });
    await store.startAttempt(id, { type: "model", step: 1 });
    const call = { toolCallId: "call-1", toolName: "calculator", input: sum };
    expect(await steps.callTool(id, 1, call, 1000)).toMatchObject({ isError: true });
    const [invocation] = await store.listToolInvocations(id);
    expect(invocation?.error?.code).toBe("tool_rejected");
  });

  it("refuses the call at once if nobody is there to decide", async () => {
    const execute = vi.fn();
    const model = mockModel(toolCall("effect", {}), text(["OK"]));
    const { runtime, store } = setup(model, new ToolRegistry().register(testTool(execute)));
    const { id } = await store.createExecution({
      id: randomUUID(),
      agent: defineAgent({ ...agent, tools: ["effect"], permissions: { effect: "ask" } }),
      input,
      metadata: {},
      durable: true,
      unattended: true,
    });
    await runtime.launch(id);
    await vi.waitFor(async () => {
      expect((await store.getExecution(id))?.status).toBe("completed");
    });
    expect(execute).not.toHaveBeenCalled();
    expect(await store.listApprovals()).toEqual([]);
    const [call] = await store.listToolInvocations(id);
    expect(call).toMatchObject({ toolName: "effect", error: { code: "tool_rejected" } });
  });

  it("does not ask about a call with the wrong input", async () => {
    const model = mockModel(toolCall("calculator", { expression: 1 }), text(["Sorry"]));
    const { runtime, store } = setup(model);
    expect((await runtime.execute({ agent: asking, input })).status).toBe("completed");
    expect(await store.listApprovals()).toEqual([]);
  });

  it("hides a denied tool and refuses calls of it", async () => {
    const model = mockModel(toolCall("calculator", sum), text(["No"]));
    const { runtime, store } = setup(model);
    const denied = { ...agent, permissions: { calculator: "deny" as const } };
    const { id } = await runtime.execute({ agent: denied, input });
    expect(model.doStreamCalls[0]?.tools ?? []).toEqual([]);
    const [call] = await store.listToolInvocations(id);
    expect(call?.error?.code).toBe("tool_denied");
  });

  it("lets an agent override what a tool asks for", async () => {
    const tool = { ...testTool(() => "done"), permission: "ask" as const };
    const model = mockModel(toolCall("effect", {}), text(["OK"]));
    const { runtime, store } = setup(model, new ToolRegistry().register(tool));
    const allowed = { ...agent, tools: ["effect"], permissions: { effect: "allow" as const } };
    expect((await runtime.execute({ agent: allowed, input })).status).toBe("completed");
    expect(await store.listApprovals()).toEqual([]);
  });

  it("ends the run when it is cancelled while it waits", async () => {
    const { runtime, store, wakeRun } = setup(mockModel(toolCall("calculator", sum)));
    const { result } = await runtime.stream({ agent: asking, input });
    const approval = await pendingApproval(store);
    await runtime.cancel(approval.executionId);
    expect((await result).status).toBe("cancelled");
    expect(wakeRun).toHaveBeenCalledOnce();
    expect((await store.getApproval(approval.id))?.status).toBe("expired");
  });

  it("wakes a cancelled run that began to wait at the last moment", async () => {
    const { runtime, store, wakeRun } = setup(mockModel(toolCall("calculator", sum)));
    const { result } = await runtime.stream({ agent: asking, input });
    const { executionId } = await pendingApproval(store);
    const record = (await store.getExecution(executionId))!;
    // What a process would have read just before the run began to wait.
    vi.spyOn(store, "getExecution").mockResolvedValueOnce({ ...record, status: "running" });
    await runtime.cancel(executionId);
    expect(wakeRun).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
    expect((await result).status).toBe("cancelled");
  });

  it("refuses to run such agents in a process that cannot wait", async () => {
    const { ApprovalUnsupportedError, ToolLoopRuntime } = await import("../src/index.js");
    const runtime = new ToolLoopRuntime({
      store: new InMemoryExecutionStore(),
      tools: new ToolRegistry().register(calculatorTool),
      providers: providersFor(mockModel()),
    });
    await expect(runtime.execute({ agent: asking, input })).rejects.toThrow(
      ApprovalUnsupportedError,
    );
  });

  it("lets the reconciler wake a run that was not told about the decision", async () => {
    const { store } = setup(mockModel());
    const { id } = await store.createExecution({
      id: randomUUID(),
      agent: defineAgent(asking),
      input,
      metadata: {},
      durable: true,
    });
    await store.startAttempt(id, { type: "model", step: 1 });
    const call = { toolCallId: "call-1", toolName: "calculator", input: sum };
    const [approval] = await store.requestApprovals(id, 1, [call]);
    const queue = {
      startRun: vi.fn(async () => {}),
      wakeRun: vi.fn(async () => {}),
      getRunState: vi.fn(async () => "active" as const),
    };
    const onError = vi.fn();
    await reconcile({ store, queue, intervalMs: -1000, onError });
    expect(queue.wakeRun).not.toHaveBeenCalled();
    await store.decideApproval(approval!.id, { approved: true });
    await reconcile({ store, queue, intervalMs: -1000, onError });
    expect(queue.wakeRun).toHaveBeenCalledExactlyOnceWith(id);
  });
});

it("reminds the model of what was said before", async () => {
  const model = mockModel(text(["Ada"]));
  const { runtime } = setup(model);
  const history = [
    { role: "user" as const, text: "I am Ada" },
    { role: "assistant" as const, text: "Hello" },
  ];
  await runtime.execute({ agent, input: { prompt: "Who am I?", history } });
  expect(
    model.doStreamCalls[0]?.prompt
      .filter(({ role }) => role !== "system")
      .map(({ role, content }) => [role, (content as { text: string }[])[0]?.text]),
  ).toEqual([
    ["user", "I am Ada"],
    ["assistant", "Hello"],
    ["user", "Who am I?"],
  ]);
});

describe("budgets and projects", () => {
  const budget: BudgetRecord = {
    id: randomUUID(),
    organizationId: "default",
    projectId: "default",
    agentId: null,
    period: "month",
    limit: 5,
    spent: 5.123,
    createdBy: "Me",
    createdAt: new Date(),
  };

  it("stops a run before the model call for which there is no money left", async () => {
    const model = mockModel(toolCall("calculator", sum), text(["42"]));
    const store = new InMemoryExecutionStore();
    const providers = providersFor(model);
    const tools = vi.fn(() => new ToolRegistry().register(calculatorTool));
    const findExhausted = vi
      .fn<BudgetGuard["findExhausted"]>()
      .mockResolvedValueOnce(null)
      .mockResolvedValue(budget);
    const steps = new DurableSteps({ store, providers, tools, budgets: { findExhausted } });
    const { id } = await store.createExecution({
      id: randomUUID(),
      agent: defineAgent(agent),
      input,
      metadata: {},
    });
    await runDurableLoop(id, steps, neverWait);
    expect(await store.getExecution(id)).toMatchObject({
      status: "failed",
      error: {
        code: "budget_exhausted",
        message: 'The monthly budget of $5 for the project "default" is used up ($5.12 spent).',
      },
    });
    expect(model.doStreamCalls).toHaveLength(1);
    expect(findExhausted).toHaveBeenCalledWith("default", "test-agent");
    expect(tools).toHaveBeenCalledWith("default");
  });

  it("starts nothing when there is no money left", async () => {
    const store = new InMemoryExecutionStore();
    const startRun = vi.fn(async () => {});
    const runtime = new DurableRuntime({
      store,
      providers: providersFor(mockModel()),
      tools: new ToolRegistry().register(calculatorTool),
      startRun,
      findExhaustedBudget: async () => budget,
    });
    await expect(runtime.start({ agent, input })).rejects.toThrow(BudgetExhaustedError);
    expect(await store.listExecutions()).toEqual([]);
    expect(startRun).not.toHaveBeenCalled();
  });
});
