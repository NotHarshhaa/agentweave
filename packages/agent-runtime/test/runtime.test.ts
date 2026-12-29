import { InMemoryExecutionStore } from "@agentweave/agent-core";
import type { AgentDefinitionInput, ExecutionEvent, ExecutionRecord } from "@agentweave/agent-core";
import { UnknownProviderError } from "@agentweave/providers";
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
import { ExecutionNotActiveError, ToolLoopRuntime } from "../src/index.js";
import { mockModel, providersFor, text, toolCall } from "./mock-model.js";

const agent: AgentDefinitionInput = {
  id: "test-agent",
  name: "Test Agent",
  model: { provider: "mock", modelId: "mock-model" },
  instructions: "Be helpful.",
};
const withCalculator = { ...agent, tools: ["calculator"] };
const input = { prompt: "What is 6 * 7?" };

function setup(model: MockLanguageModelV4, tools = new ToolRegistry().register(calculatorTool)) {
  const store = new InMemoryExecutionStore();
  return { store, runtime: new ToolLoopRuntime({ store, tools, providers: providersFor(model) }) };
}

/** A model that never responds, not even to an abort. */
const hangingModel = () =>
  new MockLanguageModelV4({ doStream: { stream: new ReadableStream({ start() {} }) } });

async function collect(events: AsyncIterable<ExecutionEvent>): Promise<ExecutionEvent[]> {
  const collected: ExecutionEvent[] = [];
  for await (const event of events) collected.push(event);
  return collected;
}

describe("ToolLoopRuntime", () => {
  it("runs a tool and returns the model's final answer", async () => {
    const model = mockModel(
      toolCall("calculator", { expression: "6 * 7" }),
      text(["It is ", "42"]),
    );
    const { runtime, store } = setup(model);

    const result = await runtime.execute({ agent: withCalculator, input });

    expect(result).toMatchObject({
      status: "completed",
      agentVersion: 1,
      output: { text: "It is 42", finishReason: "stop" },
      usage: { inputTokens: 20, outputTokens: 10, totalTokens: 30 },
    });
    expect(await store.listToolInvocations(result.id)).toMatchObject([
      { toolName: "calculator", status: "completed", output: { result: 42 } },
    ]);
    // The model is sent the tool's result in the second step.
    expect(JSON.stringify(model.doStreamCalls[1]?.prompt)).toContain('"value":{"result":42}');
  });

  it("passes instructions and model settings to the model", async () => {
    const model = mockModel(text(["Hi"]));
    const settings = { temperature: 0.2, maxOutputTokens: 100 };
    await setup(model).runtime.execute({
      agent: { ...agent, model: { ...agent.model, settings } },
      input,
    });

    expect(model.doStreamCalls[0]).toMatchObject(settings);
    expect(model.doStreamCalls[0]?.prompt[0]).toEqual(
      expect.objectContaining({ role: "system", content: "Be helpful." }),
    );
  });

  it("publishes the same events that it stores, in order", async () => {
    const { runtime, store } = setup(
      mockModel(toolCall("calculator", { expression: "6 * 7" }), text(["It is ", "42"])),
    );

    const { executionId, events, result } = await runtime.stream({ agent: withCalculator, input });
    const published = await collect(events);

    expect(published).toEqual(await store.listEvents(executionId));
    expect(published.map((event) => event.sequence)).toEqual(published.map((_, i) => i + 1));
    const types = published.map((event) => event.type);
    expect(types.filter((type, i) => type !== types[i - 1])).toEqual([
      "execution.started",
      "agent.step.started",
      "tool.call.started",
      "tool.call.completed",
      "agent.step.completed",
      "agent.step.started",
      "agent.output.delta",
      "agent.step.completed",
      "agent.completed",
    ]);
    const deltas = published.map((e) => (e.type === "agent.output.delta" ? e.data.text : ""));
    expect(deltas.join("")).toBe("It is 42");
    expect((await result).status).toBe("completed");
  });

  it("publishes an event only after it is stored, merging deltas while the store is slow", async () => {
    const chunks = Array.from({ length: 50 }, (_, i) => `${i} `);
    const { runtime, store } = setup(mockModel(text(chunks)));
    const append = store.appendEvents.bind(store);
    vi.spyOn(store, "appendEvents").mockImplementation(async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return append(...args);
    });

    const { executionId, events } = await runtime.stream({ agent, input });
    let output = "";
    let deltas = 0;
    for await (const event of events) {
      expect((await store.getExecution(executionId))?.lastSequence).toBeGreaterThanOrEqual(
        event.sequence,
      );
      if (event.type === "agent.output.delta") {
        output += event.data.text;
        deltas++;
      }
    }

    expect(output).toBe(chunks.join(""));
    expect(deltas).toBeLessThan(chunks.length);
  });

  it("finishes even if nobody reads the events", async () => {
    const { runtime } = setup(mockModel(text(["Hi"])));
    const { result } = await runtime.stream({ agent, input });
    expect((await result).status).toBe("completed");
  });

  describe("tools", () => {
    const run = async (tool: Parameters<ToolRegistry["register"]>[0], toolInput: unknown = {}) => {
      const model = mockModel(toolCall(tool.name, toolInput), text(["Done"]));
      const { runtime, store } = setup(model, new ToolRegistry().register(tool));
      const result = await runtime.execute({ agent: { ...agent, tools: [tool.name] }, input });
      return { result, model, invocations: await store.listToolInvocations(result.id) };
    };

    it("offers the model only the tools the agent lists", async () => {
      const model = mockModel(text(["Hi"]));
      const secret = defineTool({
        name: "secret",
        description: "Not for this agent",
        inputSchema: z.object({}),
        execute: () => null,
      });
      const { runtime } = setup(model, new ToolRegistry().register(calculatorTool, secret));
      await runtime.execute({ agent: withCalculator, input });

      expect(model.doStreamCalls[0]?.tools?.map((tool) => tool.name)).toEqual(["calculator"]);
    });

    it("does not run a tool the agent does not list, even if the model calls it", async () => {
      const execute = vi.fn();
      const secret = defineTool({
        name: "secret",
        description: "Not for this agent",
        inputSchema: z.object({}),
        execute,
      });
      const model = mockModel(toolCall("secret", {}), text(["Sorry"]));
      const { runtime, store } = setup(model, new ToolRegistry().register(calculatorTool, secret));
      const result = await runtime.execute({ agent: withCalculator, input });

      expect(execute).not.toHaveBeenCalled();
      expect(result.status).toBe("completed");
      expect(await store.listToolInvocations(result.id)).toMatchObject([{ status: "failed" }]);
    });

    it("gives tools the execution they run in", async () => {
      let context: ToolContext | undefined;
      const { result } = await run(
        defineTool({
          name: "inspect",
          description: "Records its context",
          inputSchema: z.object({}),
          execute: (_, received) => void (context = received),
        }),
      );
      expect(context).toMatchObject({ executionId: result.id, toolCallId: "call-1" });
      expect(context?.abortSignal).toBeInstanceOf(AbortSignal);
    });

    it.each([
      ["throws", () => Promise.reject(new Error("Service is down")), "Service is down"],
      ["returns something that is not JSON", () => 1n, "BigInt"],
    ])("lets the model recover when a tool %s", async (_, execute, message) => {
      const { result, model, invocations } = await run(
        defineTool({
          name: "broken",
          description: "Fails",
          inputSchema: z.object({}),
          execute,
        }),
      );

      expect(result).toMatchObject({ status: "completed", output: { text: "Done" } });
      expect(invocations).toMatchObject([{ status: "failed", error: { code: "tool_error" } }]);
      expect(invocations[0]?.error?.message).toContain(message);
      expect(JSON.stringify(model.doStreamCalls[1]?.prompt)).toContain(message);
    });

    it("does not run a tool with input that fails its schema", async () => {
      const execute = vi.fn();
      const { invocations } = await run(
        defineTool({
          name: "strict",
          description: "Needs a count",
          inputSchema: z.object({ count: z.number() }),
          execute,
        }),
        { count: "many" },
      );
      expect(execute).not.toHaveBeenCalled();
      expect(invocations).toMatchObject([{ status: "failed", input: { count: "many" } }]);
    });
  });

  describe("failures", () => {
    it("fails when the agent uses up its steps", async () => {
      const step = toolCall("calculator", { expression: "1 + 1" });
      const { runtime } = setup(mockModel(step, step, step));
      const result = await runtime.execute({
        agent: { ...withCalculator, execution: { maxSteps: 2 } },
        input,
      });

      expect(result).toMatchObject({
        status: "failed",
        output: null,
        error: { code: "max_steps_exceeded" },
        usage: { totalTokens: 30 },
      });
    });

    it("completes when the last allowed step gives an answer", async () => {
      const { runtime } = setup(mockModel(text(["Hi"])));
      const result = await runtime.execute({
        agent: { ...agent, execution: { maxSteps: 1 } },
        input,
      });
      expect(result.status).toBe("completed");
    });

    it("records model errors without printing them", async () => {
      const log = vi.spyOn(console, "error");
      const model = new MockLanguageModelV4({
        doStream: () => Promise.reject(new Error("Invalid API key")),
      });
      const result = await setup(model).runtime.execute({ agent, input });

      expect(result).toMatchObject({
        status: "failed",
        error: { code: "model_error", message: "Invalid API key" },
      });
      expect(log).not.toHaveBeenCalled();
    });

    it("fails when the time limit passes, even if the model ignores the abort", async () => {
      const result = await setup(hangingModel()).runtime.execute({
        agent: { ...agent, execution: { timeoutMs: 50 } },
        input,
      });
      expect(result).toMatchObject({ status: "failed", error: { code: "timeout" } });
    });

    it("stops the model and reports the error when events cannot be stored", async () => {
      const { runtime, store } = setup(hangingModel());
      vi.spyOn(store, "appendEvents").mockRejectedValue(new Error("Database is down"));

      const { events, result } = await runtime.stream({ agent, input });

      await expect(collect(events)).rejects.toThrow("Database is down");
      await expect(result).rejects.toThrow("Database is down");
    });
  });

  describe("cancellation", () => {
    it("cancels a running execution and interrupts its tool", async () => {
      let toolSignal: AbortSignal | undefined;
      const slow = defineTool({
        name: "slow",
        description: "Never returns",
        inputSchema: z.object({}),
        execute: (_, { abortSignal }) => {
          toolSignal = abortSignal;
          return new Promise(() => {});
        },
      });
      const { runtime, store } = setup(
        mockModel(toolCall("slow", {})),
        new ToolRegistry().register(slow),
      );
      const { executionId, events, result } = await runtime.stream({
        agent: { ...agent, tools: ["slow"] },
        input,
      });
      for await (const event of events) if (event.type === "tool.call.started") break;

      await runtime.cancel(executionId, "No longer needed");

      expect((await result).status).toBe("cancelled");
      expect(toolSignal?.aborted).toBe(true);
      expect((await store.listEvents(executionId)).at(-1)).toMatchObject({
        type: "execution.cancelled",
        data: { reason: "No longer needed" },
      });
      expect(await store.listToolInvocations(executionId)).toMatchObject([
        { status: "interrupted" },
      ]);
      await expect(runtime.cancel(executionId)).rejects.toThrow(ExecutionNotActiveError);
    });

    it("cancels through the caller's signal, including one that is already aborted", async () => {
      const model = hangingModel();
      const { runtime } = setup(model);
      const controller = new AbortController();
      const { result } = await runtime.stream({ agent, input, abortSignal: controller.signal });
      controller.abort();
      const late = runtime.execute({ agent, input, abortSignal: controller.signal });

      const statuses = (await Promise.all([result, late])).map((r: ExecutionRecord) => r.status);
      expect(statuses).toEqual(["cancelled", "cancelled"]);
    });
  });

  it("rejects invalid requests without recording an execution", async () => {
    const { runtime, store } = setup(mockModel());

    await expect(runtime.execute({ agent, input: { prompt: "" } })).rejects.toThrow();
    await expect(
      runtime.execute({ agent: { ...agent, tools: ["missing"] }, input }),
    ).rejects.toThrow(UnknownToolError);
    await expect(
      runtime.execute({ agent: { ...agent, model: { provider: "x", modelId: "y" } }, input }),
    ).rejects.toThrow(UnknownProviderError);

    expect(await store.listExecutions()).toEqual([]);
  });
});
