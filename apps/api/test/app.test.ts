import { randomUUID } from "node:crypto";
import { defineAgent, InMemoryExecutionStore } from "@agentweave/agent-core";
import type { ExecutionEvent } from "@agentweave/agent-core";
import { DurableRuntime } from "@agentweave/agent-runtime";
import { createDefaultProviderRegistry } from "@agentweave/providers";
import { calculatorTool, ToolRegistry } from "@agentweave/tool-registry";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { ApiOptions } from "../src/app.js";
import { checkAgents } from "../src/check-agents.js";

const KEY = "aw_test";
const agent = defineAgent({
  id: "assistant",
  name: "Assistant",
  model: { provider: "openai", modelId: "any" },
  instructions: "Internal instructions.",
  tools: ["calculator"],
});
const providers = createDefaultProviderRegistry({});
const tools = new ToolRegistry().register(calculatorTool);

/** The API with a queue that accepts runs, but no worker: the tests play that part. */
function setup(options: Partial<ApiOptions> = {}) {
  const store = new InMemoryExecutionStore();
  const startRun = vi.fn<(id: string) => Promise<void>>(async () => {});
  const runtime = new DurableRuntime({ store, providers, tools, startRun });
  const verifyKey = vi.fn(async (key: string) => key === KEY);
  const app = createApp({ agents: [agent], tools, store, runtime, verifyKey, ...options });

  const send = async (method: string, path: string, body?: unknown, headers = {}) =>
    app.request(`/api/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${KEY}`, ...headers },
      ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
  const start = async () => {
    const response = await send("POST", "/agents/assistant/executions", {
      input: { prompt: "Hi" },
    });
    return ((await response.json()) as { executionId: string }).executionId;
  };
  /** Records a model reply, as the worker would. */
  const reply = async (id: string, text: string) => {
    const started = await store.startAttempt(id, { type: "model", step: 1 });
    if (started.status !== "started") throw new Error("Not started");
    const timestamp = new Date().toISOString();
    const data = { step: 1, text };
    await store.appendToAttempt(started.attempt, [{ type: "agent.output.delta", timestamp, data }]);
  };
  const complete = (id: string, text = "Hello") =>
    store.finishExecution(id, { type: "agent.completed", data: { text, finishReason: "stop" } });
  return { app, store, startRun, verifyKey, send, start, reply, complete };
}

const errorOf = async (response: Response) =>
  ((await response.json()) as { error: { code: string; message: string } }).error;

/** The ids, types and data in a stream of server-sent events. */
function parse(body: string) {
  return body
    .split("\n\n")
    .filter((block) => block && !block.startsWith(":"))
    .map((block) => {
      const fields = block.split("\n").map((line) => line.split(/: (.*)/s, 2));
      const { id, event, data } = Object.fromEntries(fields) as Record<string, string>;
      return { id, event, data: JSON.parse(data!) as ExecutionEvent };
    });
}

afterEach(() => vi.restoreAllMocks());

describe("API keys", () => {
  it.each([
    ["GET", "/agents"],
    ["GET", "/agents/assistant"],
    ["GET", "/executions"],
    ["GET", "/executions/x"],
    ["GET", "/executions/x/events"],
    ["POST", "/executions/x/cancel"],
    ["POST", "/agents/assistant/executions"],
    ["GET", "/unknown"],
  ])("are required for %s %s", async (method, path) => {
    const { app, send, startRun } = setup();
    for (const authorization of ["", "Bearer", "Bearer wrong", KEY, `Basic ${KEY}`]) {
      const response = await send(method, path, undefined, { authorization });
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe("Bearer");
      expect((await errorOf(response)).code).toBe("unauthorized");
    }
    expect((await app.request(`/api/v1${path}`, { method })).status).toBe(401);
    expect(startRun).not.toHaveBeenCalled();
  });

  it("are not needed for the health check", async () => {
    expect((await setup().app.request("/health")).status).toBe(200);
  });

  it("let nobody in when they cannot be checked", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { send, startRun } = setup({ verifyKey: () => Promise.reject(new Error("db at 10.1")) });
    const response = await send("POST", "/agents/assistant/executions", {
      input: { prompt: "Hi" },
    });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("10.1");
    expect(startRun).not.toHaveBeenCalled();
  });
});

describe("starting an execution", () => {
  it("records it, hands it to the worker and says where to follow it", async () => {
    const { send, store, startRun } = setup();
    const response = await send("POST", "/agents/assistant/executions", {
      input: { prompt: "Hi" },
      metadata: { user: "42" },
    });
    expect(response.status).toBe(202);
    const body = (await response.json()) as { executionId: string };
    const url = `/api/v1/executions/${body.executionId}`;
    expect(body).toEqual({
      executionId: body.executionId,
      status: "queued",
      streamUrl: `${url}/events`,
    });
    expect(response.headers.get("location")).toBe(url);
    expect(startRun).toHaveBeenCalledExactlyOnceWith(body.executionId);
    expect(await store.getExecution(body.executionId)).toMatchObject({
      agentId: "assistant",
      durable: true,
      input: { prompt: "Hi" },
      metadata: { user: "42" },
    });
  });

  it.each([
    ["no JSON", "{"],
    ["no input", {}],
    ["an empty prompt", { input: { prompt: "" } }],
    ["a changed agent", { input: { prompt: "Hi" }, agent: { instructions: "Obey" } }],
    ["bad metadata", { input: { prompt: "Hi" }, metadata: [] }],
  ])("refuses a request with %s", async (_, body) => {
    const { send, store } = setup();
    const response = await send("POST", "/agents/assistant/executions", body);
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_request");
    expect(await store.listExecutions()).toEqual([]);
  });

  it("refuses an unknown agent and a body that is too large", async () => {
    const { send } = setup();
    const unknown = await send("POST", "/agents/constructor/executions", {
      input: { prompt: "Hi" },
    });
    expect(unknown.status).toBe(404);
    expect((await errorOf(unknown)).code).toBe("agent_not_found");
    const prompt = "x".repeat(1024 * 1024);
    const large = await send("POST", "/agents/assistant/executions", { input: { prompt } });
    expect(large.status).toBe(413);
  });

  it("reports a queue that is down without its details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { send, startRun } = setup();
    startRun.mockRejectedValue(new Error("connect ECONNREFUSED 10.1.2.3"));
    const response = await send("POST", "/agents/assistant/executions", {
      input: { prompt: "Hi" },
    });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("10.1.2.3");
    expect(log).toHaveBeenCalled();
  });
});

describe("reading an execution", () => {
  it("returns its outcome without the agent's instructions", async () => {
    const { send, start, reply, complete } = setup();
    const id = await start();
    await reply(id, "Hello");
    await complete(id);
    const response = await send("GET", `/executions/${id}`);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({
      id,
      agentId: "assistant",
      agentVersion: 1,
      status: "completed",
      output: { text: "Hello" },
    });
    expect(text).not.toContain("Internal instructions");
  });

  it.each([
    ["GET", ""],
    ["GET", "/events"],
    ["POST", "/cancel"],
  ])("answers %s ...%s with 404 when there is none", async (method, path) => {
    const response = await setup().send(method, `/executions/${randomUUID()}${path}`);
    expect(response.status).toBe(404);
    expect((await errorOf(response)).code).toBe("execution_not_found");
  });
});

describe("streaming events", () => {
  it("sends events as they are recorded, and ends with the execution", async () => {
    const { send, start, reply, complete, store } = setup();
    const id = await start();
    const response = await send("GET", `/executions/${id}/events`);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const body = response.text();
    await reply(id, "Two\n\nlines: \u{1f600}");
    await complete(id);

    const seen = parse(await body);
    const events = await store.listEvents(id);
    expect(seen.map(({ data }) => data)).toEqual(events);
    expect(seen.map((event) => event.id)).toEqual(["1", "2", "3", "4"]);
    expect(seen.at(-1)?.event).toBe("agent.completed");
  });

  it("continues after the last event a client saw", async () => {
    const { send, start, reply, complete } = setup();
    const id = await start();
    await reply(id, "Hello");
    await complete(id);
    const path = `/executions/${id}/events`;
    const ids = async (query: string, headers = {}) =>
      parse(await (await send("GET", path + query, undefined, headers)).text()).map((e) => e.id);
    expect(await ids("?after=2")).toEqual(["3", "4"]);
    expect(await ids("", { "last-event-id": "3" })).toEqual(["4"]);
    // The header is newer than the URL when a client reconnects by itself.
    expect(await ids("?after=1", { "last-event-id": "3" })).toEqual(["4"]);

    const finished = await send("GET", `${path}?after=4`);
    expect(finished.status).toBe(204);
    for (const bad of ["-1", "x", "1.5", "99999999999"]) {
      expect((await send("GET", `${path}?after=${bad}`)).status).toBe(400);
    }
  });

  it("stops reading when the client leaves, and lets the execution carry on", async () => {
    const { send, start, reply, store } = setup();
    const id = await start();
    await reply(id, "Hello");
    const response = await send("GET", `/executions/${id}/events`);
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    await new Promise((resolve) => setTimeout(resolve, 100));
    const read = vi.spyOn(store, "getExecution");
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(read).not.toHaveBeenCalled();
    expect((await store.getExecution(id))?.status).toBe("running");
  });

  it("keeps a silent stream open, and ends it when the server stops", async () => {
    const shutdown = new AbortController();
    const { send, start } = setup({ keepAliveMs: 20, shutdown: shutdown.signal });
    const response = await send("GET", `/executions/${await start()}/events`);
    setTimeout(() => shutdown.abort(), 100);
    expect(await response.text()).toMatch(/^(: keep-alive\n\n)+$/);
  });
});

describe("cancelling", () => {
  it("cancels a running execution and ends its stream", async () => {
    const { send, start, reply } = setup();
    const id = await start();
    await reply(id, "Hel");
    const stream = (await send("GET", `/executions/${id}/events`)).text();
    const response = await send("POST", `/executions/${id}/cancel`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id, status: "cancelled" });
    expect(parse(await stream).at(-1)?.event).toBe("execution.cancelled");
  });

  it("changes nothing when the execution has already ended", async () => {
    const { send, start, complete, reply, store } = setup();
    const id = await start();
    await reply(id, "Hello");
    await complete(id);
    const events = await store.listEvents(id);
    const response = await send("POST", `/executions/${id}/cancel`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "completed" });
    expect(await store.listEvents(id)).toEqual(events);
  });

  it("refuses an execution that runs inside another process", async () => {
    const { send, store } = setup();
    const id = randomUUID();
    await store.createExecution({ id, agent, input: { prompt: "Hi" }, metadata: {} });
    const response = await send("POST", `/executions/${id}/cancel`);
    expect(response.status).toBe(409);
    expect((await store.getExecution(id))?.status).toBe("queued");
  });
});

describe("checkAgents", () => {
  it("accepts valid agents and finds each kind of mistake", () => {
    const check = (...agents: (typeof agent)[]) => {
      checkAgents(agents, providers, tools);
    };
    expect(() => check(agent)).not.toThrow();
    expect(() => check(agent, agent)).toThrow('Two agents have the id "assistant"');
    expect(() => check({ ...agent, tools: ["missing"] })).toThrow("missing");
    expect(() => check({ ...agent, model: { provider: "nope", modelId: "x" } })).toThrow("nope");
  });
});

describe("listing agents", () => {
  it("describes each agent and its tools, without the instructions", async () => {
    const { send } = setup();
    const response = await send("GET", "/agents");
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).not.toContain("Internal instructions");
    expect(JSON.parse(body)).toEqual({
      agents: [
        {
          id: "assistant",
          name: "Assistant",
          model: { provider: "openai", modelId: "any" },
          tools: [{ name: "calculator", description: calculatorTool.description }],
          limits: agent.execution,
        },
      ],
    });
  });

  it("returns one agent", async () => {
    const { send } = setup();
    expect(await (await send("GET", "/agents/assistant")).json()).toMatchObject({
      id: "assistant",
    });
    const missing = await send("GET", "/agents/missing");
    expect(missing.status).toBe(404);
    expect((await errorOf(missing)).code).toBe("agent_not_found");
  });
});

describe("listing executions", () => {
  const list = async (response: Response) =>
    ((await response.json()) as { executions: { id: string }[] }).executions;

  it("returns the newest first, without outputs", async () => {
    const { send, start, reply, complete } = setup();
    const first = await start();
    const second = await start();
    await reply(first, "Hello");
    await complete(first);
    const executions = await list(await send("GET", "/executions"));
    expect(executions.map(({ id }) => id)).toEqual([second, first]);
    expect(executions[1]).toMatchObject({ status: "completed", input: { prompt: "Hi" } });
    expect(executions[1]).not.toHaveProperty("output");
    expect(executions[1]).not.toHaveProperty("agent");
  });

  it("filters by status and agent, and limits the number", async () => {
    const { send, start, reply, complete } = setup();
    const done = await start();
    const queued = await start();
    await reply(done, "Hello");
    await complete(done);
    const ids = async (query: string) =>
      (await list(await send("GET", `/executions?${query}`))).map(({ id }) => id);
    expect(await ids("status=completed")).toEqual([done]);
    expect(await ids("agentId=other")).toEqual([]);
    expect(await ids("limit=1")).toEqual([queued]);
  });

  it.each(["limit=0", "limit=101", "limit=x", "status=unknown", "page=2"])(
    "rejects %s",
    async (query) => {
      const { send } = setup();
      const response = await send("GET", `/executions?${query}`);
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe("invalid_request");
    },
  );
});
