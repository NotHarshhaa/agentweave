import { randomUUID } from "node:crypto";
import {
  AttemptSupersededError,
  defineAgent,
  InMemoryExecutionStore,
} from "@agentweave/agent-core";
import type { AgentDefinitionInput, ExecutionEvent, ToolWork } from "@agentweave/agent-core";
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
import { DurableRuntime, DurableSteps, followExecution } from "../src/index.js";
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

/** Runs the loop in this process, where the worker would run it through the Workflow SDK. */
function setup(model: MockLanguageModelV4, tools = new ToolRegistry().register(calculatorTool)) {
  const store = new InMemoryExecutionStore();
  const options = { store, tools, providers: providersFor(model) };
  const steps = new DurableSteps(options);
  const startRun = vi.fn(async (id: string) => void runDurableLoop(id, steps));
  const runtime = new DurableRuntime({ ...options, startRun });
  return { store, steps, runtime, startRun };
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
  return { ...context, id, work, call: () => context.steps.callTool(id, 1, call, 1000) };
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
    await runDurableLoop("id", {
      load: async () => ({ prompt: "Hi", maxSteps: 9, timeoutMs: 100 }),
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
    });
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
    await runDurableLoop(id, steps);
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
    const startRun = async (id: string) => void runDurableLoop(id, steps);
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
