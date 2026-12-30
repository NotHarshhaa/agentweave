import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { defineAgent, InMemoryExecutionStore } from "@agentweave/agent-core";
import type { ExecutionRecord } from "@agentweave/agent-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildTrace, otlpOptionsFrom, sendTraces, startTraceExport } from "../src/index.js";
import type { PendingTraces, toOtlp } from "../src/index.js";

const agent = defineAgent({
  id: "helper",
  name: "Helper",
  model: { provider: "test", modelId: "small" },
  instructions: "Secret instructions.",
});
const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 };
const id = "11111111-2222-4333-8444-555555555555";
const call = { toolCallId: "c1", toolName: "send" };

async function begin() {
  const store = new InMemoryExecutionStore();
  const metadata = { source: "workflow", workflowRunId: "w1", secret: "mine" };
  await store.createExecution({ id, agent, input: { prompt: "Secret prompt" }, metadata });
  const model = async (step: number) => {
    const start = await store.startAttempt(id, { type: "model", step });
    if (start.status !== "started") throw new Error("Not started");
    return start.attempt;
  };
  const trace = async () => buildTrace((await store.getExecution(id))!, await store.listEvents(id));
  return { store, model, trace };
}

describe("buildTrace", () => {
  it("shows model calls, approvals and tools, also those that were interrupted", async () => {
    const { store, model, trace } = await begin();
    await model(1);
    // Another process takes over.
    const attempt = await model(1);
    const timestamp = new Date().toISOString();
    const data = { step: 1, text: "Secret text", finishReason: "tool-calls", usage };
    await store.appendToAttempt(attempt, [{ type: "agent.step.completed", timestamp, data }]);
    const [approval] = await store.requestApprovals(id, 1, [{ ...call, input: "Secret input" }]);
    expect((await trace()).spans.at(-1)).toMatchObject({ kind: "approval", endedAt: null });
    await store.decideApproval(approval!.id, { approved: true });
    const tool = await store.startAttempt(id, {
      type: "tool",
      step: 1,
      ...call,
      input: "Secret input",
    });
    if (tool.status !== "started") throw new Error("Not started");
    const error = { code: "tool_error", message: "No such address" };
    await store.appendToAttempt(tool.attempt, [
      { type: "tool.call.failed", timestamp, data: { step: 1, ...call, error } },
    ]);
    await model(2);
    await store.finishExecution(id, {
      type: "agent.failed",
      data: { error: { code: "model_error", message: "Overloaded" } },
    });

    const { id: traceId, spans } = await trace();
    expect(traceId).toBe("11111111222243338444555555555555");
    expect(spans.map(({ name, error: failure }) => [name, failure])).toEqual([
      ["invoke_agent Helper", "Overloaded"],
      ["chat small", "Interrupted"],
      ["chat small", null],
      ["wait_for_approval send", null],
      ["execute_tool send", "No such address"],
      ["chat small", "Overloaded"],
    ]);
    const [root, , answered, waited] = spans;
    expect(root!.attributes).toMatchObject({
      "agentweave.workflow_run_id": "w1",
      "error.type": "model_error",
    });
    expect(answered!.attributes).toMatchObject({
      "gen_ai.usage.input_tokens": 10,
      "agentweave.attempt": 2,
    });
    expect(waited!.attributes).toMatchObject({ "agentweave.approved": true });
    expect(new Set(spans.map((span) => span.id)).size).toBe(spans.length);
    for (const span of spans) {
      expect(span.id).toMatch(/^[0-9a-f]{16}$/);
      expect(span.endedAt).not.toBeNull();
    }
    expect((await trace()).spans).toEqual(spans);
    expect(JSON.stringify(spans)).not.toMatch(/Secret|mine/);
  });

  it("ends what was going on when the run is cancelled", async () => {
    const { store, model, trace } = await begin();
    await model(1);
    await store.finishExecution(id, { type: "execution.cancelled", data: { reason: "Stop" } });
    expect((await trace()).spans[1]).toMatchObject({
      error: "Cancelled",
      endedAt: expect.any(String) as string,
    });
  });
});

describe("OpenTelemetry", () => {
  const closers: (() => void)[] = [];
  afterEach(() => closers.splice(0).forEach((close) => close()));

  const collector = async (status: () => number) => {
    const bodies: ReturnType<typeof toOtlp>[] = [];
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        response.writeHead(status()).end("{}");
        bodies.push(JSON.parse(Buffer.concat(chunks).toString()) as (typeof bodies)[number]);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    closers.push(() => server.close());
    const { port } = server.address() as AddressInfo;
    return { bodies, url: `http://127.0.0.1:${port}/v1/traces` };
  };

  it("is set up with the standard variables", () => {
    expect(otlpOptionsFrom({})).toBeNull();
    const OTEL_EXPORTER_OTLP_ENDPOINT = "http://localhost:4318/";
    expect(
      otlpOptionsFrom({
        OTEL_EXPORTER_OTLP_ENDPOINT,
        OTEL_EXPORTER_OTLP_HEADERS: "authorization=Basic%20abc==, x-team = a",
        OTEL_SERVICE_NAME: "mine",
      }),
    ).toEqual({
      url: "http://localhost:4318/v1/traces",
      headers: { authorization: "Basic abc==", "x-team": "a" },
      serviceName: "mine",
    });
    expect(otlpOptionsFrom({ OTEL_EXPORTER_OTLP_ENDPOINT, OTEL_SDK_DISABLED: "true" })).toBeNull();
    expect(() => otlpOptionsFrom({ OTEL_EXPORTER_OTLP_ENDPOINT: "localhost" })).toThrow("http");
  });

  it("gets spans in its own format", async () => {
    const { bodies, url } = await collector(() => 200);
    const { model, trace } = await begin();
    await model(1);
    await sendTraces([await trace()], { url });
    const { resourceSpans } = bodies[0]!;
    expect(resourceSpans[0]!.resource.attributes).toEqual([
      { key: "service.name", value: { stringValue: "agentweave" } },
    ]);
    const [root, chat] = resourceSpans[0]!.scopeSpans[0]!.spans;
    expect(root!.startTimeUnixNano).toMatch(/^\d{19}$/);
    expect(chat).toMatchObject({ parentSpanId: root!.spanId, kind: 3 });
    expect(chat!.attributes).toContainEqual({ key: "agentweave.step", value: { intValue: "1" } });
  });

  it("gets each run, again if it was down", async () => {
    let status = 503;
    const { bodies, url } = await collector(() => status);
    const { store } = await begin();
    await store.finishExecution(id, { type: "execution.cancelled", data: { reason: "Stop" } });
    let pending: ExecutionRecord[] = [(await store.getExecution(id))!];
    const queue: PendingTraces = {
      take: async (_options, send) => {
        const runs = pending;
        if (runs.length > 0) await send(runs, store);
        pending = [];
        return runs.length;
      },
    };
    const onError = vi.fn(() => (status = 200));
    closers.push(startTraceExport({ queue, collector: { url }, intervalMs: 10, onError }));
    await vi.waitFor(() => expect(pending).toEqual([]));
    expect(onError).toHaveBeenCalledOnce();
    expect(bodies).toHaveLength(2);
  });
});
