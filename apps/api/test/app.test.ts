import { randomUUID } from "node:crypto";
import { defineAgent, InMemoryExecutionStore } from "@agentweave/agent-core";
import type { ExecutionEvent, ExecutionStore, McpToolRecord } from "@agentweave/agent-core";
import { DurableRuntime, EvaluationRuntime, WorkflowRuntime } from "@agentweave/agent-runtime";
import {
  ApiKeyStore,
  AuditLog,
  BudgetStore,
  ConversationStore,
  DatasetStore,
  EvaluationRunStore,
  ManagedAgentStore,
  McpServerStore,
  MemoryStore,
  OrganizationStore,
  PostgresExecutionStore,
  PriceStore,
  UsageStore,
  UserStore,
  WorkflowRunStore,
  WorkflowStore,
} from "@agentweave/database";
import { openPglite } from "@agentweave/database/testing";
import { MemoryLibrary } from "@agentweave/memory";
import { createDefaultProviderRegistry } from "@agentweave/providers";
import { calculatorTool, ToolRegistry } from "@agentweave/tool-registry";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { ApiOptions } from "../src/app.js";
import { authenticateWith } from "../src/authenticate.js";
import { checkAgents } from "../src/check-agents.js";
import { SignInLimiter } from "../src/sign-in-limiter.js";

// Hashing passwords is slow on purpose, and more so on a busy machine.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const KEY = "aw_test";
/** An API key that can only use the default project. */
const caller = {
  id: "1",
  name: "Member",
  role: "member" as const,
  userId: null,
  projectId: null,
  organizations: {},
};
const agent = defineAgent({
  id: "assistant",
  name: "Assistant",
  model: { provider: "openai", modelId: "any" },
  instructions: "Internal instructions.",
  tools: ["calculator"],
});
const providers = createDefaultProviderRegistry({});
const tools = new ToolRegistry().register(calculatorTool);

const remoteTools: McpToolRecord[] = [
  { name: "docs__search", remoteName: "search", description: "Searches", inputSchema: {} },
];

let database: Awaited<ReturnType<typeof openPglite>>;

beforeAll(async () => {
  database = await openPglite();
  await database.migrate();
}, 60_000);
afterAll(() => database.close());
afterEach(async () => {
  await database.db.execute(
    "truncate agents, api_keys, users, invites, mcp_servers, workflows, workflow_runs, conversations, memories, datasets, evaluation_runs cascade",
  );
});

/** The API with a queue that accepts runs, but no worker: the tests play that part. */
function setup({
  store = new InMemoryExecutionStore(),
  ...options
}: Partial<ApiOptions> & { store?: ExecutionStore } = {}) {
  const startRun = vi.fn<(id: string) => Promise<void>>(async () => {});
  const wakeRun = vi.fn<(id: string) => Promise<void>>(async () => {});
  const runtime = new DurableRuntime({ store, providers, tools, startRun, wakeRun });
  const verifyKey = vi.fn(async (key: string) =>
    key === KEY ? { ...caller, name: "Test key", role: "admin" as const } : null,
  );
  const readTools = vi.fn(async () => remoteTools);
  const mcp = { store: new McpServerStore(database.db), readTools };
  const organizations = new OrganizationStore(database.db);
  const accounts = {
    users: new UserStore(database.db),
    keys: new ApiKeyStore(database.db),
    organizations,
  };
  const workflowRuns = new WorkflowRunStore(database.db);
  const workflows = {
    store: new WorkflowStore(database.db, "default"),
    runs: workflowRuns,
    runtime: new WorkflowRuntime({
      runs: workflowRuns,
      queue: { startRun, wakeRun },
      check: (definition) => runtime.check(definition),
    }),
  };
  const memories = new MemoryStore(database.db, "default");
  const embed = vi.fn(async (_model: unknown, texts: string[]) => texts.map(() => [1, 0]));
  const memory = {
    store: memories,
    library: new MemoryLibrary({ store: memories, embed }),
    providers: providers.listEmbedding(),
  };
  const evaluationRuns = new EvaluationRunStore(database.db);
  const evaluations = {
    datasets: new DatasetStore(database.db, "default"),
    runs: evaluationRuns,
    runtime: new EvaluationRuntime({
      runs: evaluationRuns,
      queue: { startRun, wakeRun },
      check: (definition) => runtime.check(definition),
    }),
  };
  const app = createApp({
    openProject: () => ({
      memory,
      conversations: new ConversationStore(database.db, "default"),
      evaluations,
      managedAgents: new ManagedAgentStore(database.db, "default"),
      tools,
      workflows,
      store,
      runtime,
    }),
    agents: [agent],
    providers: providers.list(),
    mcp,
    verifyKey,
    accounts,
    governance: {
      organizations,
      audit: new AuditLog(database.db),
      budgets: new BudgetStore(database.db),
      prices: new PriceStore(database.db),
      usage: new UsageStore(database.db),
    },
    ...options,
  });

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
  return {
    app,
    store,
    accounts,
    workflows,
    evaluations,
    embed,
    readTools,
    startRun,
    wakeRun,
    verifyKey,
    send,
    start,
    reply,
    complete,
  };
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
    // Those of memories and MCP servers can be added while the API runs.
    expect(() => check({ ...agent, tools: ["memory__faq__search"] })).not.toThrow();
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
          tools: [
            {
              name: "calculator",
              description: calculatorTool.description,
              permission: "allow",
              available: true,
            },
          ],
          limits: agent.execution,
          source: "code",
          published: true,
          publishedVersion: null,
          hasDraft: false,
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

describe("approvals", () => {
  async function waiting(context: ReturnType<typeof setup>) {
    const id = await context.start();
    await context.reply(id, "Let me check.");
    const call = { toolCallId: "call-1", toolName: "calculator", input: { expression: "1+1" } };
    const [approval] = await context.store.requestApprovals(id, 1, [call]);
    return { id, approvalId: approval!.id };
  }

  it("lists what waits, records who decided, and wakes the run", async () => {
    const context = setup();
    const { send, store, wakeRun } = context;
    const { id, approvalId } = await waiting(context);

    const listed = await send("GET", "/approvals?status=pending");
    expect(await listed.json()).toMatchObject({
      approvals: [{ id: approvalId, executionId: id, toolName: "calculator", status: "pending" }],
    });
    const decide = (body: unknown) => send("POST", `/approvals/${approvalId}/decision`, body);
    const response = await decide({ approved: false, reason: "Not now" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "rejected",
      reason: "Not now",
      decidedBy: "Test key",
    });
    expect(wakeRun).toHaveBeenCalledExactlyOnceWith(id);
    expect((await store.getExecution(id))?.status).toBe("running");

    const again = await decide({ approved: true });
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe("approval_closed");
  });

  it("keeps the decision when the run cannot be woken", async () => {
    const context = setup();
    const { approvalId } = await waiting(context);
    context.wakeRun.mockRejectedValue(new Error("Queue is down"));
    const path = `/approvals/${approvalId}/decision`;
    expect((await context.send("POST", path, { approved: true })).status).toBe(200);
    expect((await context.store.getApproval(approvalId))?.status).toBe("approved");
  });

  it("rejects bad decisions and unknown approvals", async () => {
    const context = setup();
    const { approvalId } = await waiting(context);
    const path = `/approvals/${approvalId}/decision`;
    for (const body of ["{", {}, { approved: "yes" }, { approved: true, decidedBy: "Me" }]) {
      expect((await context.send("POST", path, body)).status).toBe(400);
    }
    const unknown = `/approvals/${randomUUID()}/decision`;
    expect((await context.send("POST", unknown, { approved: true })).status).toBe(404);
  });

  it("wakes a waiting run that is cancelled", async () => {
    const context = setup();
    const { id, approvalId } = await waiting(context);
    await context.send("POST", `/executions/${id}/cancel`);
    expect(context.wakeRun).toHaveBeenCalledExactlyOnceWith(id);
    expect((await context.store.getApproval(approvalId))?.status).toBe("expired");
  });
});

describe("MCP servers", () => {
  const server = { id: "docs", name: "Docs", url: "https://docs.example/mcp" };

  it("are added with their tools, updated and removed", async () => {
    const { send, readTools } = setup();
    const created = await send("POST", "/mcp-servers", server);
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({
      ...server,
      tokenVariable: null,
      tools: remoteTools,
    });
    expect((await send("POST", "/mcp-servers", server)).status).toBe(409);

    readTools.mockResolvedValue([]);
    expect(await (await send("GET", "/mcp-servers")).json()).toMatchObject({
      servers: [{ tools: remoteTools }],
    });
    expect(await (await send("POST", "/mcp-servers/docs/sync")).json()).toMatchObject({
      tools: [],
    });
    expect((await send("DELETE", "/mcp-servers/docs")).status).toBe(204);
    expect((await send("DELETE", "/mcp-servers/docs")).status).toBe(404);
    expect((await send("POST", "/mcp-servers/docs/sync")).status).toBe(404);
  });

  it("are refused if they are not described properly or do not answer", async () => {
    const { send, readTools } = setup();
    const wrong = [
      { id: "Not a slug" },
      { url: "file:///etc/passwd" },
      { url: "docs" },
      { tokenVariable: "DATABASE_URL" },
      { tokenVariable: "secret-token" },
      { token: "secret" },
    ];
    for (const change of wrong) {
      expect((await send("POST", "/mcp-servers", { ...server, ...change })).status).toBe(400);
    }
    expect(readTools).not.toHaveBeenCalled();
    readTools.mockRejectedValue(new Error("Could not connect"));
    const response = await send("POST", "/mcp-servers", server);
    expect(response.status).toBe(502);
    expect((await errorOf(response)).message).toBe("Could not connect");
    expect(await (await send("GET", "/mcp-servers")).json()).toEqual({ servers: [] });
  });

  it("are only for admins", async () => {
    const verifyKey = async () => ({ ...caller, projectId: "default" });
    const { send, readTools } = setup({ verifyKey });
    for (const [method, path] of [
      ["GET", "/mcp-servers"],
      ["POST", "/mcp-servers"],
      ["POST", "/mcp-servers/docs/sync"],
      ["DELETE", "/mcp-servers/docs"],
    ] as const) {
      const response = await send(method, path, method === "POST" ? server : undefined);
      expect(response.status).toBe(403);
      expect((await errorOf(response)).code).toBe("admin_required");
    }
    expect(readTools).not.toHaveBeenCalled();
    expect((await send("GET", "/tools")).status).toBe(200);
  });

  it("do not break the agents that used them when they are gone", async () => {
    const gone = defineAgent({ ...agent, tools: ["docs__search"] });
    const { send } = setup({ agents: [gone] });
    expect(await (await send("GET", "/agents/assistant")).json()).toMatchObject({
      tools: [{ name: "docs__search", available: false }],
    });
    const start = await send("POST", "/agents/assistant/executions", { input: { prompt: "Hi" } });
    expect(start.status).toBe(409);
    expect((await errorOf(start)).code).toBe("unknown_tool");
  });
});

describe("managed agents", () => {
  const { id: _id, ...rest } = agent;
  const definition = { ...rest, id: "writer", name: "Writer" };
  const withStore = () => setup({ store: new PostgresExecutionStore(database.db) });
  const input = { prompt: "Hi" };

  it("run their draft in the playground, and what is published everywhere else", async () => {
    const { send, store } = withStore();
    const run = async (kind: "playground" | "executions") => {
      const response = await send("POST", `/agents/writer/${kind}`, { input });
      expect(response.status).toBe(202);
      const { executionId } = (await response.json()) as { executionId: string };
      const { agentVersion, agent: ran, metadata } = (await store.getExecution(executionId))!;
      return { agentVersion, instructions: ran.instructions, metadata };
    };
    const save = (instructions: string) =>
      send("PUT", "/agents/writer/draft", { ...definition, instructions });

    expect((await send("POST", "/agents", { ...definition, instructions: "One" })).status).toBe(
      201,
    );
    const early = await send("POST", "/agents/writer/executions", { input });
    expect(early.status).toBe(409);
    expect((await errorOf(early)).code).toBe("not_published");
    expect(await run("playground")).toEqual({
      agentVersion: 1,
      instructions: "One",
      metadata: { source: "playground" },
    });

    expect(await (await send("POST", "/agents/writer/publish")).json()).toMatchObject({
      published: { version: 1 },
      createdBy: "Test key",
    });
    await save("Two");
    expect(await run("playground")).toMatchObject({ agentVersion: 2, instructions: "Two" });
    expect(await run("executions")).toMatchObject({ agentVersion: 1, instructions: "One" });
    expect(await run("playground")).toMatchObject({ agentVersion: 2 });
    const shown = await (await send("GET", "/agents/writer")).json();
    expect(shown).toMatchObject({ source: "managed", publishedVersion: 1, hasDraft: true });
    expect(JSON.stringify(shown)).not.toContain("One");

    await send("POST", "/agents/writer/publish");
    expect(await run("executions")).toMatchObject({ agentVersion: 2, instructions: "Two" });
    expect(await (await send("GET", "/agents/writer")).json()).toMatchObject({ hasDraft: false });
    expect(await (await send("GET", "/agents/writer/versions")).json()).toMatchObject({
      versions: [{ version: 2 }, { version: 1, definition: { instructions: "One" } }],
    });
  });

  it("can be deleted without losing their runs", async () => {
    const { send, store } = withStore();
    await send("POST", "/agents", definition);
    await send("POST", "/agents/writer/playground", { input });
    expect((await send("DELETE", "/agents/writer")).status).toBe(204);
    expect((await send("GET", "/agents/writer")).status).toBe(404);
    expect(await store.listExecutions({ agentId: "writer" })).toHaveLength(1);
    expect((await send("POST", "/agents", definition)).status).toBe(201);
  });

  it("cannot replace or change agents defined in code", async () => {
    const { send } = setup();
    expect((await send("POST", "/agents", agent)).status).toBe(409);
    for (const [method, path] of [
      ["GET", "/agents/assistant/draft"],
      ["PUT", "/agents/assistant/draft"],
      ["GET", "/agents/assistant/versions"],
      ["POST", "/agents/assistant/publish"],
      ["POST", "/agents/assistant/playground"],
      ["DELETE", "/agents/assistant"],
    ] as const) {
      const response = await send(method, path, method === "GET" ? undefined : agent);
      expect((await errorOf(response)).code).toBe("defined_in_code");
    }
  });

  it("are checked when they are saved", async () => {
    const { send } = setup();
    for (const change of [
      { id: "Not a slug" },
      { instructions: "" },
      { tools: ["missing"] },
      { model: { provider: "missing", modelId: "any" } },
      { permissions: { calculator: "maybe" } },
      { execution: { maxSteps: 1000 } },
    ]) {
      expect((await send("POST", "/agents", { ...definition, ...change })).status).toBe(400);
    }
    expect((await send("POST", "/agents", definition)).status).toBe(201);
    expect((await send("POST", "/agents", definition)).status).toBe(409);
    expect((await send("PUT", "/agents/writer/draft", { ...definition, id: "x" })).status).toBe(
      400,
    );
    expect((await send("PUT", "/agents/other/draft", definition)).status).toBe(404);
  });
});

describe("workflows", () => {
  const definition = {
    id: "report",
    name: "Report",
    steps: [
      { id: "research", agent: "assistant", prompt: "Look up {{input}}" },
      { id: "write", agent: "assistant", prompt: "Write about {{steps.research}}" },
    ],
  };
  const input = { prompt: "bees" };
  const withStore = () => setup({ store: new PostgresExecutionStore(database.db) });
  interface Run {
    runId: string;
    status: string;
    output: string | null;
    steps: { status: string; executionId: string | null }[];
  }

  it("run their steps one after the other, and return the last answer", async () => {
    const { send, store, workflows, startRun, reply, complete } = withStore();
    expect((await send("POST", "/workflows", definition)).status).toBe(201);
    const response = await send("POST", "/workflows/report/runs", { input });
    expect(response.status).toBe(202);
    const { runId } = (await response.json()) as Run;
    expect(response.headers.get("location")).toBe(`/api/v1/workflow-runs/${runId}`);
    const show = async () => (await (await send("GET", `/workflow-runs/${runId}`)).json()) as Run;

    const [first, second] = (await show()).steps;
    expect([first?.status, second?.status]).toEqual(["queued", "pending"]);
    expect(startRun).toHaveBeenCalledExactlyOnceWith(first?.executionId);
    expect((await store.getExecution(first!.executionId!))?.input.prompt).toBe("Look up bees");

    await reply(first!.executionId!, "Honey");
    await complete(first!.executionId!, "Honey");
    await workflows.runtime.advanceAfter(first!.executionId!);
    const next = (await show()).steps[1]!.executionId!;
    expect((await store.getExecution(next))?.input.prompt).toBe("Write about Honey");
    await reply(next, "All about honey");
    await complete(next, "All about honey");
    await workflows.runtime.advanceAfter(next);
    expect(await show()).toMatchObject({
      status: "completed",
      output: "All about honey",
      startedBy: "Test key",
    });
    expect(await (await send("GET", "/workflow-runs?workflowId=report")).json()).toMatchObject({
      runs: [{ id: runId }],
    });
  });

  it("can be changed, cancelled and deleted", async () => {
    const { send, wakeRun } = withStore();
    await send("POST", "/workflows", definition);
    const { runId } = (await (
      await send("POST", "/workflows/report/runs", { input })
    ).json()) as Run;
    const renamed = { ...definition, name: "Changed" };
    expect(await (await send("PUT", "/workflows/report", renamed)).json()).toMatchObject({
      definition: { name: "Changed" },
    });
    expect((await send("DELETE", "/workflows/report")).status).toBe(204);
    expect((await send("GET", "/workflows/report")).status).toBe(404);

    const cancelled = await send("POST", `/workflow-runs/${runId}/cancel`);
    expect(await cancelled.json()).toMatchObject({
      status: "cancelled",
      definition: { name: "Report" },
      steps: [{ status: "cancelled" }, { status: "skipped" }],
    });
    expect(wakeRun).toHaveBeenCalledOnce();
    expect((await send("POST", `/workflow-runs/${randomUUID()}/cancel`)).status).toBe(404);
  });

  it("need agents that exist and are published", async () => {
    const { send, startRun } = withStore();
    const withAgent = (id: string) => ({
      ...definition,
      steps: [{ id: "only", agent: id, prompt: "{{input}}" }],
    });
    expect((await send("POST", "/workflows", withAgent("writer"))).status).toBe(400);
    await send("POST", "/agents", { ...agent, id: "writer" });
    expect((await send("POST", "/workflows", withAgent("writer"))).status).toBe(201);
    expect((await send("POST", "/workflows", withAgent("writer"))).status).toBe(409);

    const early = await send("POST", "/workflows/report/runs", { input });
    expect(early.status).toBe(409);
    expect((await errorOf(early)).message).toContain("not published");
    expect(startRun).not.toHaveBeenCalled();
    await send("POST", "/agents/writer/publish");
    expect((await send("POST", "/workflows/report/runs", { input })).status).toBe(202);
  });
});

describe("accounts", () => {
  const password = "correct horse battery";
  const ann = { email: "ann@example.com", name: "Ann", password };

  /** The API as the server sets it up, for people who are signed in. */
  function withUsers() {
    const users = new UserStore(database.db);
    const keys = new ApiKeyStore(database.db);
    const organizations = new OrganizationStore(database.db);
    const context = setup({ verifyKey: authenticateWith({ users, keys, organizations }) });
    const as =
      (token = "") =>
      (method: string, path: string, body?: unknown) =>
        context.send(method, path, body, { authorization: token ? `Bearer ${token}` : "" });
    const join = async (role: "admin" | "member", user = ann) => {
      const { token: invite } = await users.createInvite(role, "Me");
      const response = await as()("POST", "/auth/join", { token: invite, ...user });
      expect(response.status).toBe(201);
      return (await response.json()) as { token: string; user: { id: string } };
    };
    return { ...context, users, as, join };
  }

  it("let people join, sign in and out, and change their password", async () => {
    const { as, join } = withUsers();
    const { token } = await join("member");
    expect(await (await as(token)("GET", "/me")).json()).toMatchObject({
      name: "Ann",
      role: "member",
    });
    const signIn = (secret: string) =>
      as()("POST", "/auth/sign-in", { email: " ANN@example.com", password: secret });
    expect((await signIn("wrong")).status).toBe(401);
    const second = (await (await signIn(password)).json()) as { token: string };

    const change = (current: string, next: string) =>
      as(second.token)("POST", "/me/password", { current, next });
    expect((await change("wrong", "a new long password")).status).toBe(403);
    expect((await change(password, "short")).status).toBe(400);
    expect((await change(password, "a new long password")).status).toBe(204);
    expect((await as(token)("GET", "/me")).status).toBe(401);
    expect((await signIn(password)).status).toBe(401);

    expect((await as(second.token)("POST", "/me/sign-out")).status).toBe(204);
    expect((await as(second.token)("GET", "/me")).status).toBe(401);
  });

  it("let admins invite, change and shut out others", async () => {
    const { as, join } = withUsers();
    const admin = await join("admin");
    const send = as(admin.token);
    const created = await send("POST", "/invites", { role: "member" });
    const { token: invite, invite: record } = (await created.json()) as {
      token: string;
      invite: { id: string };
    };
    expect(JSON.stringify(await (await send("GET", "/invites")).json())).not.toContain(invite);
    expect(await (await as()("POST", "/auth/invite", { token: invite })).json()).toEqual({
      kind: "join",
      role: "member",
    });
    expect((await send("DELETE", `/invites/${record.id}`)).status).toBe(204);
    const late = await as()("POST", "/auth/join", { token: invite, ...ann, email: "x@y.zz" });
    expect(late.status).toBe(410);

    const bob = await join("member", { ...ann, email: "bob@example.com", name: "Bob" });
    const reset = await send("POST", `/users/${bob.user.id}/password-reset`);
    const { token: resetToken } = (await reset.json()) as { token: string };
    const next = { token: resetToken, password: "bobs brand new password" };
    expect((await as()("POST", "/auth/reset", next)).status).toBe(201);
    expect((await as(bob.token)("GET", "/me")).status).toBe(401);

    const self = await send("PUT", `/users/${admin.user.id}`, { role: "member" });
    expect((await errorOf(self)).code).toBe("last_admin");
    expect((await send("PUT", `/users/${bob.user.id}`, { disabled: true })).status).toBe(200);
    expect((await send("PUT", `/users/${randomUUID()}`, { disabled: true })).status).toBe(404);
    const listed = JSON.stringify(await (await send("GET", "/users")).json());
    expect(listed).toContain("bob@example.com");
    expect(listed).not.toContain("scrypt");
  });

  it("keep members from managing others", async () => {
    const { as, join, accounts } = withUsers();
    const { token, user } = await join("member");
    const send = as(token);
    for (const [method, path, body] of [
      ["GET", "/users"],
      ["PUT", `/users/${user.id}`, { role: "admin" }],
      ["POST", `/users/${user.id}/password-reset`],
      ["GET", "/invites"],
      ["POST", "/invites", { role: "admin" }],
      ["DELETE", `/invites/${randomUUID()}`],
      ["GET", "/api-keys"],
      ["POST", "/api-keys", { name: "Mine", role: "admin" }],
      ["DELETE", `/api-keys/${randomUUID()}`],
      ["GET", "/mcp-servers"],
    ] as const) {
      expect((await send(method, path, body)).status).toBe(403);
    }
    expect(await accounts.keys.list()).toEqual([]);
    expect((await send("GET", "/agents")).status).toBe(200);
  });

  it("let admins manage API keys, which are for members unless they say otherwise", async () => {
    const { send, accounts } = setup();
    const created = await send("POST", "/api-keys", { name: "Website" });
    const { id, key, role } = (await created.json()) as { id: string; key: string; role: string };
    expect(role).toBe("member");
    expect(await accounts.keys.verify(key)).toMatchObject({ name: "Website", role: "member" });
    expect(JSON.stringify(await (await send("GET", "/api-keys")).json())).not.toContain(key);
    expect((await send("DELETE", `/api-keys/${id}`)).status).toBe(204);
    expect((await send("DELETE", `/api-keys/${id}`)).status).toBe(404);
    expect(await accounts.keys.verify(key)).toBeNull();
    expect((await send("POST", "/me/password", {})).status).toBe(409);
  });

  it("limit how often somebody can guess a password", async () => {
    const limiter = new SignInLimiter();
    const wrong = vi.fn(async () => null);
    for (let i = 0; i < 10; i++) expect(await limiter.run("ann", wrong)).toBeNull();
    expect(await limiter.run("ann", async () => "right")).toBe("limited");
    expect(await limiter.run("bob", async () => "right")).toBe("right");
    vi.useFakeTimers({ now: Date.now() + 16 * 60 * 1000 });
    expect(await limiter.run("ann", async () => "right")).toBe("right");
    vi.useRealTimers();

    // Guesses at the same time count as well.
    const many = Array.from({ length: 30 }, () => limiter.run("eve", wrong));
    expect((await Promise.all(many)).filter((result) => result === "limited")).toHaveLength(26);
  });
});

describe("conversations", () => {
  const onDatabase = () => setup({ store: new PostgresExecutionStore(database.db) });

  it("answers messages one after another", async () => {
    const { send, startRun, reply, complete, store } = onDatabase();
    const created = await send("POST", "/conversations", { agentId: "assistant" });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const say = (prompt: string) => send("POST", `/conversations/${id}/messages`, { prompt });

    const first = await say("I am Ada");
    expect(first.status).toBe(202);
    const { executionId, streamUrl } = (await first.json()) as Record<string, string>;
    expect(startRun).toHaveBeenCalledExactlyOnceWith(executionId);
    expect(streamUrl).toBe(`/api/v1/executions/${executionId}/events`);

    const busy = await say("Hello?");
    expect(busy.status).toBe(409);
    expect((await errorOf(busy)).code).toBe("conversation_busy");

    await reply(executionId!, "Hello Ada");
    await complete(executionId!, "Hello Ada");
    const second = (await (await say("Who am I?")).json()) as { executionId: string };
    expect((await store.getExecution(second.executionId))?.input.history).toHaveLength(2);
    // Lists stay small.
    const { executions } = (await (await send("GET", "/executions")).json()) as {
      executions: { input: unknown }[];
    };
    expect(executions[0]?.input).toEqual({ prompt: "Who am I?" });
    expect(await (await send("GET", `/conversations/${id}`)).json()).toMatchObject({
      title: "I am Ada",
      createdBy: "Test key",
      turns: [{ output: "Hello Ada" }, { status: "queued" }],
    });
    expect((await send("DELETE", `/conversations/${id}`)).status).toBe(204);
    expect((await send("GET", `/conversations/${id}`)).status).toBe(404);
  });

  it("needs an agent that exists", async () => {
    const { send } = onDatabase();
    expect((await send("POST", "/conversations", { agentId: "nobody" })).status).toBe(404);
    expect((await send("POST", "/conversations/x/messages", { prompt: "Hi" })).status).toBe(404);
  });
});

describe("memories", () => {
  const embedding = { provider: "google", modelId: "gemini-embedding-001" };
  const faq = { id: "faq", name: "FAQ", description: "Answers", embedding };

  it("keeps texts and finds them", async () => {
    const { send, embed } = setup();
    expect((await send("POST", "/memories", faq)).status).toBe(201);
    expect((await errorOf(await send("POST", "/memories", faq))).code).toBe("id_taken");
    const entry = { title: "Refunds", text: "They take 5 days." };
    const saved = await send("POST", "/memories/faq/entries", entry);
    expect(saved.status).toBe(201);
    const { id } = (await saved.json()) as { id: string };
    expect(embed).toHaveBeenCalledWith(embedding, ["Refunds\n\nThey take 5 days."], undefined);
    expect(await (await send("GET", "/memories/faq")).json()).toMatchObject({
      entryCount: 1,
      entries: [{ ...entry, createdBy: "Test key", executionId: null }],
    });
    const found = await send("POST", "/memories/faq/search", { query: "refund" });
    expect(await found.json()).toEqual({ matches: [{ entryId: id, ...entry, score: 1 }] });
    expect((await send("DELETE", `/memories/faq/entries/${id}`)).status).toBe(204);
    expect((await send("DELETE", `/memories/faq/entries/${id}`)).status).toBe(404);
    expect((await send("DELETE", "/memories/faq")).status).toBe(204);
  });

  it("explains what is wrong with the embedding model", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { send, embed } = setup();
    const anthropic = { ...faq, embedding: { provider: "anthropic", modelId: "x" } };
    const unsupported = await send("POST", "/memories", anthropic);
    expect(unsupported.status).toBe(400);
    expect((await errorOf(unsupported)).message).toContain("google, openai");

    await send("POST", "/memories", faq);
    embed.mockRejectedValue(Object.assign(new Error("secret url"), { name: "AI_APICallError" }));
    const failed = await send("POST", "/memories/faq/search", { query: "x" });
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain("secret url");
  });
});

describe("evaluations", () => {
  const dataset = {
    id: "support",
    name: "Support",
    cases: [{ id: "sum", input: { prompt: "1+1" }, checks: [{ type: "contains", value: "2" }] }],
  };

  it("edits datasets", async () => {
    const { send } = setup();
    expect((await send("POST", "/datasets", dataset)).status).toBe(201);
    expect((await errorOf(await send("POST", "/datasets", dataset))).code).toBe("id_taken");
    expect((await send("PUT", "/datasets/support", { ...dataset, id: "other" })).status).toBe(400);
    expect((await send("PUT", "/datasets/support", { ...dataset, name: "New" })).status).toBe(200);
    expect(await (await send("GET", "/datasets")).json()).toMatchObject({
      datasets: [{ id: "support", name: "New", caseCount: 1 }],
    });
    expect((await send("POST", "/datasets", { ...dataset, cases: [] })).status).toBe(400);
    expect((await send("DELETE", "/datasets/support")).status).toBe(204);
    expect((await send("GET", "/datasets/support")).status).toBe(404);
  });

  it("runs them, and finds regressions", async () => {
    const store = new PostgresExecutionStore(database.db);
    const { send, startRun, reply, complete, evaluations } = setup({ store });
    await send("POST", "/datasets", dataset);
    const evaluate = async (answer: string) => {
      const response = await send("POST", "/datasets/support/runs", { agentId: "assistant" });
      expect(response.status).toBe(202);
      const { runId } = (await response.json()) as { runId: string };
      const executionId = startRun.mock.lastCall![0];
      await reply(executionId, answer);
      await complete(executionId, answer);
      await evaluations.runtime.advanceAfter(executionId);
      return runId;
    };
    const first = await evaluate("It is 2.");
    expect(await (await send("GET", `/evaluation-runs/${first}/comparison`)).json()).toEqual({
      comparison: null,
    });
    const second = await evaluate("No idea");
    expect(await (await send("GET", `/evaluation-runs/${second}`)).json()).toMatchObject({
      status: "completed",
      counts: { total: 1, passed: 0, failed: 1 },
      cases: [{ id: "sum", status: "failed", output: "No idea" }],
    });
    const comparison = await send("GET", `/evaluation-runs/${second}/comparison`);
    expect(await comparison.json()).toMatchObject({
      comparison: { baselineId: first, regressed: 1, cases: [{ change: "regressed" }] },
    });
    expect((await send("GET", "/evaluation-runs?datasetId=support")).status).toBe(200);
  });

  it("cancels runs", async () => {
    const store = new PostgresExecutionStore(database.db);
    const { send, wakeRun } = setup({ store });
    await send("POST", "/datasets", dataset);
    const response = await send("POST", "/datasets/support/runs", { agentId: "assistant" });
    const { runId } = (await response.json()) as { runId: string };
    const cancelled = await send("POST", `/evaluation-runs/${runId}/cancel`);
    expect(await cancelled.json()).toMatchObject({ status: "cancelled", counts: { error: 1 } });
    expect(wakeRun).toHaveBeenCalledOnce();
    expect((await send("POST", "/evaluation-runs/x/cancel")).status).toBe(404);
  });

  it("say what is missing", async () => {
    const { send } = setup();
    expect((await send("POST", "/datasets/x/runs", { agentId: "assistant" })).status).toBe(404);
    const judge = { provider: "gone", modelId: "x" };
    await send("POST", "/datasets", { ...dataset, judge });
    expect((await send("POST", "/datasets/support/runs", { agentId: "nobody" })).status).toBe(404);
    const unknown = await send("POST", "/datasets/support/runs", { agentId: "assistant" });
    expect(unknown.status).toBe(409);
    expect((await errorOf(unknown)).code).toBe("unknown_provider");
  });
});
