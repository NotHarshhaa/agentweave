import { defineAgent } from "@agentweave/agent-core";
import {
  ApiKeyStore,
  AuditLog,
  BudgetStore,
  McpServerStore,
  OrganizationStore,
  PostgresExecutionStore,
  PriceStore,
  UsageStore,
  UserStore,
} from "@agentweave/database";
import { openPglite } from "@agentweave/database/testing";
import { createDefaultProviderRegistry } from "@agentweave/providers";
import { calculatorTool, ToolRegistry } from "@agentweave/tool-registry";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { authenticateWith } from "../src/authenticate.js";
import { openProjectWith } from "../src/project-services.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const agent = defineAgent({
  id: "assistant",
  name: "Assistant",
  model: { provider: "openai", modelId: "small" },
  instructions: "Internal instructions.",
});
const password = "correct horse battery";
const input = { prompt: "Hi" };

type Send = (method: string, path: string, body?: unknown, project?: string) => Promise<Response>;

let database: Awaited<ReturnType<typeof openPglite>>;
let as: (token: string) => Send;
let admin: Send;
/** Runs the organization "acme", but not the installation. */
let owner: Send;
/** Belongs to "acme". */
let member: Send;
/** Belongs to another organization. */
let stranger: Send;
const startRun = vi.fn(async () => {});

/** Wired as in the server, except for the queue and the models. */
beforeAll(async () => {
  database = await openPglite();
  await database.migrate();
  const { db } = database;
  const organizations = new OrganizationStore(db);
  const accounts = { users: new UserStore(db), keys: new ApiKeyStore(db), organizations };
  const providers = createDefaultProviderRegistry({});
  const app = createApp({
    agents: [agent],
    providers: providers.list(),
    mcp: { store: new McpServerStore(db), readTools: async () => [] },
    openProject: openProjectWith({
      db,
      queue: { startRun, wakeRun: async () => {} },
      providers,
      embed: async (_model, texts) => texts.map(() => [1, 0]),
      tools: new ToolRegistry().register(calculatorTool),
    }),
    verifyKey: authenticateWith(accounts),
    accounts,
    governance: {
      organizations,
      audit: new AuditLog(db),
      budgets: new BudgetStore(db),
      prices: new PriceStore(db),
      usage: new UsageStore(db),
    },
  });
  as = (token) => async (method, path, body, project) =>
    app.request(`/api/v1${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(project && { "x-agentweave-project": project }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  const join = async (name: string, invite: string) => {
    const email = `${name}@example.com`;
    const answer = await as("")("POST", "/auth/join", { token: invite, email, name, password });
    return as(((await answer.json()) as { token: string }).token);
  };
  const invite = async (send: Send, body: object) =>
    ((await (await send("POST", "/invites", body)).json()) as { token: string }).token;

  admin = await join("root", (await accounts.users.createInvite("admin", "Test")).token);
  for (const id of ["acme", "other"]) {
    expect((await admin("POST", "/organizations", { id, name: id })).status).toBe(201);
  }
  const organizationId = "acme";
  owner = await join("owner", await invite(admin, { organizationId, organizationRole: "admin" }));
  member = await join("member", await invite(owner, { organizationId }));
  stranger = await join("stranger", await invite(admin, { organizationId: "other" }));
  for (const [send, id] of [
    [owner, "acme-app"],
    [owner, "acme-lab"],
  ] as const) {
    const created = await send("POST", "/organizations/acme/projects", { id, name: id });
    expect(created.status).toBe(201);
  }
  await admin("POST", "/organizations/other/projects", { id: "other-app", name: "Other" });
});
afterAll(() => database.close());

const codeOf = async (response: Response) =>
  ((await response.json()) as { error: { code: string } }).error.code;

describe("projects", () => {
  it("are listed for those who can use them", async () => {
    const projectsOf = async (send: Send) => {
      const me = (await (await send("GET", "/me")).json()) as {
        organizations: { id: string; role: string; projects: { id: string }[] }[];
      };
      return me.organizations.map(({ id, role, projects }) => [
        id,
        role,
        projects.map((project) => project.id),
      ]);
    };
    expect(await projectsOf(member)).toEqual([["acme", "member", ["acme-app", "acme-lab"]]]);
    expect(await projectsOf(owner)).toEqual([["acme", "admin", ["acme-app", "acme-lab"]]]);
    expect(await projectsOf(stranger)).toEqual([["other", "member", ["other-app"]]]);
    expect(await projectsOf(admin)).toHaveLength(3);
  });

  it("keep their data to themselves", async () => {
    const created = await member("POST", "/agents", { ...agent, id: "own" }, "acme-app");
    expect(created.status).toBe(201);
    const started = await member("POST", "/agents/assistant/executions", { input }, "acme-app");
    const { executionId } = (await started.json()) as { executionId: string };
    const paths = ["/agents/own", `/executions/${executionId}`, `/executions/${executionId}/trace`];
    for (const path of paths) {
      expect((await member("GET", path, undefined, "acme-app")).status).toBe(200);
      expect((await member("GET", path, undefined, "acme-lab")).status).toBe(404);
      expect((await admin("GET", path, undefined, "acme-lab")).status).toBe(404);
      const refused = await stranger("GET", path, undefined, "acme-app");
      expect(await codeOf(refused)).toBe("project_not_found");
    }
    const cancel = `/executions/${executionId}/cancel`;
    expect((await member("POST", cancel, undefined, "acme-lab")).status).toBe(404);
    const list = await member("GET", "/executions", undefined, "acme-lab");
    expect(await list.json()).toEqual({ executions: [] });
    // Without a header it is the default project, which is not for everybody.
    expect(await codeOf(await member("GET", "/agents"))).toBe("project_not_found");
    expect((await admin("GET", "/agents")).status).toBe(200);
  });

  it("limit API keys", async () => {
    const make = async (send: Send, body: object) => send("POST", "/api-keys", body);
    const created = await make(owner, { name: "App", projectId: "acme-app" });
    const { id, key } = (await created.json()) as { id: string; key: string };
    expect((await as(key)("GET", "/agents")).status).toBe(200);
    expect((await as(key)("GET", "/agents/own")).status).toBe(200);
    expect((await as(key)("GET", "/agents", undefined, "acme-lab")).status).toBe(404);
    expect((await as(key)("GET", "/api-keys")).status).toBe(403);
    expect((await as(key)("GET", "/organizations/acme")).status).toBe(404);

    expect((await make(member, { name: "x", projectId: "acme-app" })).status).toBe(403);
    expect((await make(owner, { name: "x", projectId: "other-app" })).status).toBe(403);
    expect((await make(owner, { name: "x", role: "admin" })).status).toBe(403);
    expect((await make(owner, { name: "x" })).status).toBe(403);
    await make(admin, { name: "Everything", role: "admin" });
    const listed = (await (await owner("GET", "/api-keys")).json()) as { keys: object[] };
    expect(listed.keys).toMatchObject([{ id, projectId: "acme-app" }]);
    expect((await stranger("DELETE", `/api-keys/${id}`)).status).toBe(403);
    expect((await owner("DELETE", `/api-keys/${id}`)).status).toBe(204);
    expect((await as(key)("GET", "/agents")).status).toBe(401);
  });

  it("can be archived and restored", async () => {
    const path = "/organizations/acme/projects/acme-lab";
    expect((await owner("PUT", path, { archived: true })).status).toBe(200);
    expect((await member("GET", "/agents", undefined, "acme-lab")).status).toBe(404);
    expect((await owner("PUT", path, { archived: false, name: "Lab" })).status).toBe(200);
    expect((await member("GET", "/agents", undefined, "acme-lab")).status).toBe(200);
    const main = "/organizations/default/projects/default";
    expect(await codeOf(await admin("PUT", main, { archived: true }))).toBe("default_project");
    expect((await owner("PUT", "/organizations/acme/projects/other-app", {})).status).toBe(404);
  });
});

describe("organizations", () => {
  it("are managed by their own admins", async () => {
    const path = "/organizations/acme";
    expect((await owner("PUT", path, { name: "Acme" })).status).toBe(200);
    const details = (await (await owner("GET", path)).json()) as {
      members: { userId: string; name: string }[];
    };
    const { userId } = details.members.find(({ name }) => name === "member")!;
    expect((await owner("PUT", `${path}/members/${userId}`, { role: "member" })).status).toBe(200);
    const email = "stranger@example.com";
    const added = await owner("POST", `${path}/members`, { email });
    const { userId: addedId } = (await added.json()) as { userId: string };
    expect((await stranger("GET", "/agents", undefined, "acme-app")).status).toBe(200);
    expect((await owner("DELETE", `${path}/members/${addedId}`)).status).toBe(204);
    expect((await stranger("GET", "/agents", undefined, "acme-app")).status).toBe(404);
    const nobody = await owner("POST", `${path}/members`, { email: "nobody@example.com" });
    expect(await codeOf(nobody)).toBe("user_not_found");

    for (const [send, status] of [
      [member, 403],
      [stranger, 404],
    ] as const) {
      expect((await send("GET", path)).status).toBe(status);
      expect((await send("PUT", path, { name: "Mine" })).status).toBe(status);
      expect((await send("POST", `${path}/members`, { email })).status).toBe(status);
      expect((await send("GET", `${path}/usage`)).status).toBe(status);
      expect((await send("POST", "/invites", { organizationId: "acme" })).status).toBe(status);
    }
    expect((await owner("POST", "/organizations", { id: "x", name: "x" })).status).toBe(403);
    expect((await owner("GET", "/users")).status).toBe(403);
    expect((await owner("GET", "/invites")).status).toBe(403);
    expect((await owner("GET", "/mcp-servers")).status).toBe(403);
    // Nobody can make themselves an admin of everything.
    const invite = { organizationId: "acme", role: "admin" };
    expect((await owner("POST", "/invites", invite)).status).toBe(403);
  });
});

describe("costs and budgets", () => {
  /** Runs an agent, and answers as the worker would. */
  const run = async (projectId: string) => {
    const response = await member("POST", "/agents/assistant/executions", { input }, projectId);
    if (response.status !== 202) return codeOf(response);
    const { executionId } = (await response.json()) as { executionId: string };
    const store = new PostgresExecutionStore(database.db);
    const start = await store.startAttempt(executionId, { type: "model", step: 1 });
    if (start.status !== "started") throw new Error("Not started");
    const usage = { inputTokens: 1000, outputTokens: 1000, totalTokens: 2000 };
    const data = { step: 1, text: "Hello", finishReason: "stop", usage };
    const timestamp = new Date().toISOString();
    await store.appendToAttempt(start.attempt, [{ type: "agent.step.completed", timestamp, data }]);
    const output = { text: "Hello", finishReason: "stop" };
    await store.finishExecution(executionId, { type: "agent.completed", data: output });
    return executionId;
  };

  it("are known once a model has a price, and stop runs", async () => {
    const id = await run("acme-lab");
    const get = async (path: string) =>
      (await member("GET", path, undefined, "acme-lab")).json() as Promise<Record<string, unknown>>;
    expect(await get(`/executions/${id}`)).toMatchObject({ cost: null });
    expect(await (await admin("GET", "/prices")).json()).toMatchObject({
      prices: [],
      missing: [{ provider: "openai", modelId: "small" }],
    });
    const price = {
      provider: "openai",
      modelId: "small",
      inputPerMillion: 100,
      outputPerMillion: 900,
    };
    expect((await owner("PUT", "/prices", price)).status).toBe(403);
    expect((await admin("PUT", "/prices", price)).status).toBe(200);
    expect((await get(`/executions/${id}`)).cost).toBeCloseTo(1);

    const path = "/organizations/acme/budgets";
    const budget = { projectId: "acme-lab", period: "month", limit: 1.5 };
    const created = await owner("POST", path, budget);
    const { id: budgetId, spent } = (await created.json()) as { id: string; spent: number };
    expect(spent).toBeCloseTo(1);
    expect(await codeOf(await owner("POST", path, budget))).toBe("budget_exists");
    expect((await member("POST", path, budget)).status).toBe(403);
    expect((await owner("POST", path, { ...budget, projectId: "other-app" })).status).toBe(400);
    expect(
      (await owner("POST", path, { agentId: "assistant", period: "day", limit: 1 })).status,
    ).toBe(400);

    expect(await run("acme-lab")).toMatch(/^[0-9a-f-]{36}$/);
    startRun.mockClear();
    expect(await run("acme-lab")).toBe("budget_exhausted");
    expect(startRun).not.toHaveBeenCalled();
    const usage = await get("/usage?days=7");
    expect(usage).toMatchObject({ totals: { calls: 2 }, budgets: [{ limit: 1.5 }] });
    expect((await owner("PUT", `${path}/${budgetId}`, { limit: 5 })).status).toBe(200);
    expect(await run("acme-lab")).toMatch(/^[0-9a-f-]{36}$/);
    const trace = (await get(`/executions/${id}/trace`)) as { spans: { name: string }[] };
    expect(trace.spans.map(({ name }) => name)).toEqual(["invoke_agent Assistant", "chat small"]);

    // What the whole organization may spend is not for its own admins to change.
    const whole = { projectId: null, period: "month", limit: 100 };
    expect((await owner("POST", path, whole)).status).toBe(403);
    const set = (await (await admin("POST", path, whole)).json()) as { id: string };
    expect((await owner("PUT", `${path}/${set.id}`, { limit: 999 })).status).toBe(403);
    expect((await owner("DELETE", `${path}/${set.id}`)).status).toBe(403);
    expect((await owner("DELETE", `${path}/${budgetId}`)).status).toBe(204);
    const all = await owner("GET", "/organizations/acme/usage");
    expect(await all.json()).toMatchObject({ totals: { calls: 3 } });
    expect((await admin("DELETE", "/prices?provider=openai&modelId=small")).status).toBe(204);
    expect((await admin("DELETE", "/prices?provider=openai&modelId=small")).status).toBe(404);
  });
});

describe("the audit log", () => {
  type Events = {
    events: { id: number; action: string; target: string; actor: { name: string } }[];
  };
  const read = async (send: Send, query = "") =>
    (await (await send("GET", `/audit-events?limit=200${query}`)).json()) as Events;

  it("says who changed what, without secrets", async () => {
    const send: Send = (method, path, body) => member(method, path, body, "acme-app");
    const own = { ...agent, id: "audited", instructions: "Confidential" };
    await send("POST", "/agents", own);
    await send("PUT", "/agents/audited/draft", { ...own, name: "New" });
    await send("POST", "/agents/audited/publish");
    const steps = [{ id: "one", agent: "audited", prompt: "Confidential" }];
    await send("POST", "/workflows", { id: "flow", name: "Flow", steps });
    await send("PUT", "/workflows/flow", { id: "flow", name: "Flow 2", steps });
    await send("DELETE", "/workflows/flow");
    const embedding = { provider: "openai", modelId: "embed" };
    await send("POST", "/memories", { id: "notes", name: "Notes", description: "x", embedding });
    const entry = { title: "Confidential", text: "Confidential" };
    const saved = await send("POST", "/memories/notes/entries", entry);
    const { id: entryId } = (await saved.json()) as { id: string };
    await send("DELETE", `/memories/notes/entries/${entryId}`);
    await send("DELETE", "/memories/notes");
    const cases = [{ id: "a", input, checks: [{ type: "contains", value: "x" }] }];
    const dataset = { id: "set", name: "Set", cases };
    await send("POST", "/datasets", dataset);
    await send("PUT", "/datasets/set", dataset);
    await send("DELETE", "/datasets/set");
    const conversation = await send("POST", "/conversations", { agentId: "audited" });
    const { id } = (await conversation.json()) as { id: string };
    await send("DELETE", `/conversations/${id}`);
    await send("DELETE", "/agents/audited");
    // Changes nothing, so it is not noted.
    expect((await send("DELETE", "/agents/audited")).status).toBe(404);

    const { events } = await read(owner, "&projectId=acme-app");
    const mine = events.filter(({ actor }) => actor.name === "member").reverse();
    expect(mine.map(({ action }) => action).slice(-15)).toEqual([
      "agent.created",
      "agent.draft_saved",
      "agent.published",
      "workflow.created",
      "workflow.updated",
      "workflow.deleted",
      "memory.created",
      "memory_entry.added",
      "memory_entry.deleted",
      "memory.deleted",
      "dataset.created",
      "dataset.updated",
      "dataset.deleted",
      "conversation.deleted",
      "agent.deleted",
    ]);
    expect(JSON.stringify(events)).not.toContain("Confidential");
  });

  it("shows admins of an organization only what concerns it", async () => {
    const all = await read(admin);
    const actions = new Set(all.events.map(({ action }) => action));
    for (const action of [
      "user.joined",
      "organization.created",
      "project.created",
      "project.updated",
      "member.added",
      "member.updated",
      "member.removed",
      "invite.created",
      "api_key.created",
      "api_key.revoked",
      "price.set",
      "price.removed",
      "budget.created",
      "budget.updated",
      "budget.deleted",
    ]) {
      expect(actions).toContain(action);
    }
    const some = await read(owner);
    expect(some.events.length).toBeLessThan(all.events.length);
    expect(some.events.map(({ action }) => action)).not.toContain("price.set");
    expect((await member("GET", "/audit-events")).status).toBe(403);
    expect((await owner("GET", "/audit-events?organizationId=other")).status).toBe(404);
    const older = await read(owner, `&before=${some.events[0]!.id}`);
    expect(older.events[0]).toEqual(some.events[1]);
  });

  it("does not undo a change that it could not write down", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const record = vi.spyOn(AuditLog.prototype, "record").mockRejectedValue(new Error("Full"));
    expect((await owner("PUT", "/organizations/acme", { name: "Acme" })).status).toBe(200);
    expect(log).toHaveBeenCalledOnce();
    record.mockRestore();
    log.mockRestore();
  });
});
