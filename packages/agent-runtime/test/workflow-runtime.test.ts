import { defineAgent, workflowDefinitionSchema } from "@agentweave/agent-core";
import { describe, expect, it, vi } from "vitest";
import { WorkflowRuntime } from "../src/index.js";

const none = { started: [], wake: [] };
function setup() {
  const runs = {
    create: vi.fn(async () => ({ id: "run", started: ["a"], wake: [] })),
    advance: vi.fn(async (id: string) => ({ started: [`${id}-next`], wake: [] })),
    advanceAfter: vi.fn(async () => none),
    cancel: vi.fn(async () => ({ started: [], wake: ["b"] })),
    listActive: vi.fn(async () => ["one", "two"]),
  };
  const queue = { startRun: vi.fn(async () => {}), wakeRun: vi.fn(async () => {}) };
  const check = vi.fn(async () => {});
  const onError = vi.fn();
  return {
    runs,
    queue,
    check,
    onError,
    runtime: new WorkflowRuntime({ runs, queue, check, onError }),
  };
}
const agent = defineAgent({
  id: "a",
  name: "A",
  model: { provider: "p", modelId: "m" },
  instructions: "Work.",
});
const run = {
  definition: workflowDefinitionSchema.parse({
    id: "w",
    name: "W",
    steps: [{ id: "s", agent: "a", prompt: "Hi" }],
  }),
  agents: { s: { agent } },
  input: { prompt: "Hi" },
  startedBy: "Me",
};

describe("WorkflowRuntime", () => {
  it("checks the agents before it records anything", async () => {
    const { runtime, runs, check } = setup();
    check.mockRejectedValue(new Error("No such tool"));
    await expect(runtime.start(run)).rejects.toThrow("No such tool");
    expect(runs.create).not.toHaveBeenCalled();
  });

  it("starts a run although the queue is down, because the reconciler starts the step", async () => {
    const { runtime, queue, onError } = setup();
    queue.startRun.mockRejectedValue(new Error("Queue is down"));
    expect(await runtime.start(run)).toBe("run");
    expect(onError).toHaveBeenCalledOnce();
  });

  it("wakes cancelled steps", async () => {
    const { runtime, queue } = setup();
    await runtime.cancel("run");
    expect(queue.wakeRun).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("moves on all runs, even if one cannot", async () => {
    const { runtime, runs, queue, onError } = setup();
    runs.advance.mockRejectedValueOnce(new Error("Bad run"));
    await runtime.advanceAll();
    expect(onError).toHaveBeenCalledOnce();
    expect(queue.startRun).toHaveBeenCalledExactlyOnceWith("two-next");
  });
});
