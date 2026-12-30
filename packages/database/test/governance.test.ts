import { randomUUID } from "node:crypto";
import { datasetSchema, defineAgent, workflowDefinitionSchema } from "@agentweave/agent-core";
import type { AuditEntry } from "@agentweave/agent-core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  ApiKeyStore,
  AuditLog,
  BudgetStore,
  ConversationStore,
  DatasetStore,
  EvaluationRunStore,
  ManagedAgentStore,
  MemoryStore,
  OrganizationStore,
  PostgresExecutionStore,
  PriceStore,
  TraceQueue,
  UsageStore,
  UserStore,
  WorkflowRunStore,
  WorkflowStore,
} from "../src/index.js";
import type { Session } from "../src/index.js";
import { targets } from "./databases.js";

// Hashing passwords is slow on purpose, and more so on a busy machine.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/** Other test files use the same server, so nothing here has a fixed name. */
const unique = (name: string) => `${name}-${randomUUID().slice(0, 8)}`;

describe.each(targets)("governance on $name", ({ open, skip }) => {
  describe.skipIf(skip)("", () => {
    let database: Awaited<ReturnType<typeof open>>;
    let organizations: OrganizationStore;

    beforeAll(async () => {
      database = await open();
      await database.migrate();
      organizations = new OrganizationStore(database.db);
    }, 60_000);
    afterAll(() => database.close());

    const newOrganization = async () => {
      const id = unique("org");
      return (await organizations.create({ id, name: id }))!.id;
    };
    const newProject = async (organizationId?: string) => {
      const id = unique("project");
      const owner = organizationId ?? (await newOrganization());
      return (await organizations.createProject(owner, { id, name: id }))!.id;
    };
    const agentWith = (modelId: string, id = "helper") =>
      defineAgent({
        id,
        name: "Helper",
        model: { provider: "test", modelId },
        instructions: "Help.",
      });
    /** Runs an agent that calls its model once. */
    const run = async (projectId: string, agent = agentWith("m"), tokens = [1000, 500]) => {
      const store = new PostgresExecutionStore(database.db, projectId);
      const id = randomUUID();
      await store.createExecution({ id, agent, input: { prompt: "Hi" }, metadata: {} });
      const start = await store.startAttempt(id, { type: "model", step: 1 });
      if (start.status !== "started") throw new Error("Not started");
      const [inputTokens, outputTokens] = tokens as [number, number];
      const usage = { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens };
      const timestamp = new Date().toISOString();
      const data = { step: 1, text: "Hello", finishReason: "stop", usage };
      await store.appendToAttempt(start.attempt, [
        { type: "agent.step.completed", timestamp, data },
      ]);
      const output = { text: "Hello", finishReason: "stop" };
      return store.finishExecution(id, { type: "agent.completed", data: output });
    };

    it("lets projects use the same ids without seeing each other", async () => {
      const [a, b] = [await newProject(), await newProject()];
      const agent = agentWith("m");
      for (const projectId of [a, b]) {
        const agents = new ManagedAgentStore(database.db, projectId);
        const definition = { ...agent, name: projectId };
        expect(await agents.create(definition, "Me")).not.toBeNull();
        expect(await agents.create(definition, "Me")).toBeNull();
        expect(await agents.publish("helper")).toMatchObject({ published: { version: 1 } });
        expect(await agents.list()).toMatchObject([{ draft: { name: projectId } }]);
        expect(await agents.listVersions("helper")).toHaveLength(1);

        const workflows = new WorkflowStore(database.db, projectId);
        const steps = [{ id: "one", agent: "helper", prompt: "Go" }];
        const workflow = workflowDefinitionSchema.parse({ id: "same", name: projectId, steps });
        expect(await workflows.create(workflow, "Me")).not.toBeNull();
        expect(await workflows.list()).toMatchObject([{ definition: { name: projectId } }]);

        const datasets = new DatasetStore(database.db, projectId);
        const checks = [{ type: "contains", value: "x" }];
        const cases = [{ id: "one", input: { prompt: "Hi" }, checks }];
        const dataset = datasetSchema.parse({ id: "same", name: projectId, cases });
        expect(await datasets.create(dataset, "Me")).not.toBeNull();
        expect(await datasets.list()).toMatchObject([{ definition: { name: projectId } }]);

        const memories = new MemoryStore(database.db, projectId);
        const embedding = { provider: "test", modelId: "test" };
        const memory = { id: "same", name: projectId, description: "x", embedding };
        expect(await memories.create(memory, "Me")).not.toBeNull();
        const passages = [{ text: projectId, embedding: [1, 0] }];
        await memories.addEntry({
          memoryId: "same",
          title: projectId,
          text: projectId,
          createdBy: "Me",
          passages,
        });
        expect(await memories.list()).toMatchObject([{ name: projectId, entryCount: 1 }]);
        expect(await memories.search("same", [1, 0], 5)).toMatchObject([{ text: projectId }]);
        expect(await memories.listEntries("same")).toHaveLength(1);
      }
      expect(await new WorkflowStore(database.db, a).delete("same")).toBe(true);
      expect(await new MemoryStore(database.db, a).delete("same")).toBe(true);
      expect(await new DatasetStore(database.db, a).delete("same")).toBe(true);
      expect(await new ManagedAgentStore(database.db, a).delete("helper")).toBe(true);
      expect(await new WorkflowStore(database.db, b).get("same")).not.toBeNull();
      expect(await new MemoryStore(database.db, b).get("same")).toMatchObject({ entryCount: 1 });
      expect(await new DatasetStore(database.db, b).get("same")).not.toBeNull();
      expect(await new ManagedAgentStore(database.db, b).get("helper")).not.toBeNull();
    });

    it("hides runs, conversations and approvals from other projects", async () => {
      const [a, b] = [await newProject(), await newProject()];
      const agent = agentWith("m");
      const own = new PostgresExecutionStore(database.db, a);
      const other = new PostgresExecutionStore(database.db, b);
      const id = randomUUID();
      await own.createExecution({ id, agent, input: { prompt: "Hi" }, metadata: {} });
      await own.startAttempt(id, { type: "model", step: 1 });
      const [approval] = await own.requestApprovals(id, 1, [
        { toolCallId: "1", toolName: "send", input: {} },
      ]);
      const all = new PostgresExecutionStore(database.db);
      for (const store of [own, all]) {
        expect(await store.getExecution(id)).toMatchObject({ projectId: a, cost: null });
        expect(await store.listEvents(id)).not.toHaveLength(0);
        expect(await store.listApprovals({ executionId: id })).toHaveLength(1);
      }
      expect(await other.getExecution(id)).toBeNull();
      expect(await other.listExecutions()).toEqual([]);
      expect(await other.listEvents(id)).toEqual([]);
      expect(await other.listToolInvocations(id)).toEqual([]);
      expect(await other.listApprovals()).toEqual([]);
      expect(await other.getApproval(approval!.id)).toBeNull();
      await expect(other.decideApproval(approval!.id, { approved: true })).rejects.toThrow();
      await expect(
        other.finishExecution(id, { type: "execution.cancelled", data: { reason: "No" } }),
      ).rejects.toThrow();

      const conversation = await new ConversationStore(database.db, a).create("helper", "Me");
      const elsewhere = new ConversationStore(database.db, b);
      expect(await elsewhere.get(conversation.id)).toBeNull();
      expect(await elsewhere.list()).toEqual([]);
      expect(await elsewhere.delete(conversation.id)).toBe(false);
      const turn = { conversationId: conversation.id, prompt: "Hi", agent };
      expect(await elsewhere.addTurn(turn)).toBeNull();
    });

    it("keeps the executions of workflow and evaluation runs in their project", async () => {
      const [a, b] = [await newProject(), await newProject()];
      const agent = agentWith("m");
      const executions = new PostgresExecutionStore(database.db, a);

      const steps = [{ id: "one", agent: "helper", prompt: "Go" }];
      const definition = workflowDefinitionSchema.parse({ id: "w", name: "W", steps });
      const workflowRun = await new WorkflowRunStore(database.db, a).create({
        definition,
        agents: { one: { agent } },
        input: { prompt: "Hi" },
        startedBy: "Me",
      });
      const cases = [
        { id: "one", input: { prompt: "Hi" }, checks: [{ type: "contains", value: "x" }] },
      ];
      const dataset = datasetSchema.parse({ id: "d", name: "D", cases });
      const evaluation = await new EvaluationRunStore(database.db, a).create({
        dataset,
        agent,
        startedBy: "Me",
      });
      for (const { started } of [workflowRun, evaluation]) {
        expect(await executions.getExecution(started[0]!)).toMatchObject({ projectId: a });
      }
      for (const [Store, { id }] of [
        [WorkflowRunStore, workflowRun],
        [EvaluationRunStore, evaluation],
      ] as const) {
        const elsewhere = new Store(database.db, b);
        expect(await elsewhere.get(id)).toBeNull();
        expect(await elsewhere.list()).toEqual([]);
        expect(await elsewhere.cancel(id)).toEqual({ started: [], wake: [] });
        expect(await new Store(database.db, a).get(id)).toMatchObject({ status: "running" });
        expect(await new Store(database.db).get(id)).not.toBeNull();
      }
    });

    it("manages organizations, projects and members", async () => {
      const id = await newOrganization();
      expect(await organizations.create({ id, name: "Again" })).toBeNull();
      expect(await organizations.rename(id, "New name")).toMatchObject({ name: "New name" });
      const projectId = await newProject(id);
      expect(await organizations.createProject(id, { id: projectId, name: "x" })).toBeNull();
      expect(await organizations.updateProject(projectId, { archived: true })).toMatchObject({
        archivedAt: expect.any(Date) as Date,
      });
      expect(await organizations.updateProject(projectId, { archived: false })).toMatchObject({
        archivedAt: null,
      });

      const users = new UserStore(database.db);
      const { token } = await users.createInvite("member", "Me", id, "admin");
      const email = `${randomUUID()}@example.com`;
      const password = "correct horse battery";
      const { user } = (await users.join(token, { email, name: "Ann", password })) as Session;
      expect(user.role).toBe("member");
      expect(await organizations.membershipsOf(user.id)).toEqual({ [id]: "admin" });
      expect(await organizations.setRole(id, user.id, "member")).toBe(true);
      const second = await newOrganization();
      expect(await organizations.setMemberByEmail(second, email, "member")).toBe(user.id);
      expect(await organizations.setMemberByEmail(second, "no@example.com", "member")).toBeNull();
      expect(await organizations.listMembers(second)).toMatchObject([{ email, role: "member" }]);
      expect(await organizations.removeMember(second, user.id)).toBe(true);
      expect(await organizations.removeMember(second, user.id)).toBe(false);
      expect(await organizations.membershipsOf(user.id)).toEqual({ [id]: "member" });
    });

    it("binds members' keys to a project, and admins' keys to none", async () => {
      const keys = new ApiKeyStore(database.db);
      const projectId = await newProject();
      expect(await keys.create("A", "member", projectId)).toMatchObject({ projectId });
      expect(await keys.create("B")).toMatchObject({ projectId: "default" });
      expect(await keys.create("C", "admin", projectId)).toMatchObject({ projectId: null });
    });

    it("knows what runs cost, also those from before the price was known", async () => {
      const prices = new PriceStore(database.db);
      const modelId = unique("model");
      const organizationId = await newOrganization();
      const [a, b] = [await newProject(organizationId), await newProject(organizationId)];
      const agent = agentWith(modelId);
      const early = await run(a, agent);
      expect(early.cost).toBeNull();
      expect(await prices.listMissing()).toContainEqual({ provider: "test", modelId, calls: 1 });

      const price = { provider: "test", modelId, inputPerMillion: 2, outputPerMillion: 10 };
      await prices.set(price, "Me");
      const store = new PostgresExecutionStore(database.db);
      // 1000 x 2 / 1M + 500 x 10 / 1M
      expect((await store.getExecution(early.id))!.cost).toBeCloseTo(0.007);
      await prices.set({ ...price, inputPerMillion: 4 }, "Me");
      expect((await run(a, agent)).cost).toBeCloseTo(0.009);
      expect((await store.getExecution(early.id))!.cost).toBeCloseTo(0.007);
      await run(b, agent);
      expect((await prices.list()).filter((other) => other.modelId === modelId)).toHaveLength(1);

      const usage = new UsageStore(database.db);
      const report = await usage.report({ projectId: a }, 7);
      expect(report.days).toHaveLength(7);
      expect(report.totals).toMatchObject({ calls: 2, callsWithoutPrice: 0, inputTokens: 2000 });
      expect(report.totals.cost).toBeCloseTo(0.016);
      expect(report.days.at(-1)!.cost).toBeCloseTo(0.016);
      expect(report.agents).toMatchObject([{ agentId: "helper", runs: 2, failed: 0 }]);
      expect(report.agents[0]!.medianMs).toBeGreaterThanOrEqual(0);
      const all = await usage.report({ organizationId }, 7);
      expect(all.totals.cost).toBeCloseTo(0.025);
      expect(all.projects.map(({ projectId }) => projectId)).toEqual([a, b]);

      expect(await prices.delete("test", modelId)).toBe(true);
      expect((await store.getExecution(early.id))!.cost).toBeCloseTo(0.007);
    });

    it("counts why runs failed", async () => {
      const projectId = await newProject();
      const store = new PostgresExecutionStore(database.db, projectId);
      const id = randomUUID();
      const agent = agentWith("m");
      await store.createExecution({ id, agent, input: { prompt: "Hi" }, metadata: {} });
      const error = { code: "model_error", message: "Broken" };
      await store.finishExecution(id, { type: "agent.failed", data: { error } });
      const report = await new UsageStore(database.db).report({ projectId }, 1);
      expect(report.errors).toEqual([{ code: "model_error", count: 1 }]);
      expect(report.agents).toMatchObject([{ runs: 1, failed: 1, medianMs: null, calls: 0 }]);
    });

    it("finds the budgets that are used up", async () => {
      const budgets = new BudgetStore(database.db);
      const modelId = unique("model");
      const price = { provider: "test", modelId, inputPerMillion: 1000, outputPerMillion: 0 };
      await new PriceStore(database.db).set(price, "Me");
      const organizationId = await newOrganization();
      const [a, b] = [await newProject(organizationId), await newProject(organizationId)];
      const stranger = await newProject();
      // One dollar each.
      await run(a, agentWith(modelId));
      await run(b, agentWith(modelId, "other"));
      await run(stranger, agentWith(modelId));

      const everything = { projectId: null, agentId: null, period: "month" as const, limit: 2.5 };
      const whole = (await budgets.create(organizationId, everything, "Me"))!;
      expect(whole.spent).toBeCloseTo(2);
      expect(await budgets.create(organizationId, everything, "Me")).toBeNull();
      const forAgent = { projectId: a, agentId: "helper", period: "day" as const, limit: 1 };
      const small = (await budgets.create(organizationId, forAgent, "Me"))!;
      expect(small.spent).toBeCloseTo(1);

      expect(await budgets.findExhausted(a, "helper")).toMatchObject({ id: small.id });
      expect(await budgets.findExhausted(a, "other")).toBeNull();
      expect(await budgets.findExhausted(b, "helper")).toBeNull();
      expect(await budgets.setLimit(small.id, 5)).toMatchObject({ limit: 5 });
      expect(await budgets.findExhausted(a, "helper")).toBeNull();
      await budgets.setLimit(whole.id, 2);
      expect(await budgets.findExhausted(b, "other")).toMatchObject({ id: whole.id });
      expect(await budgets.findExhausted(stranger, "helper")).toBeNull();
      expect(await budgets.listForProject(a)).toHaveLength(2);
      expect(await budgets.listForProject(b)).toHaveLength(1);
      expect(await budgets.delete(whole.id)).toBe(true);
      expect(await budgets.list(organizationId)).toHaveLength(1);
    });

    it("keeps an audit log that is read page by page", async () => {
      const log = new AuditLog(database.db);
      const organizationId = unique("org");
      const entry = (action: string, projectId: string | null = null): AuditEntry => ({
        actor: { type: "user", id: "1", name: "Ann" },
        action,
        target: "x",
        organizationId,
        projectId,
        details: { from: "a\u0000b" },
      });
      await log.record([entry("one"), entry("two", "p"), entry("three")]);
      await log.record([]);
      const organizationIds = [organizationId];
      const page = await log.list({ organizationIds, limit: 2 });
      expect(page.map(({ action }) => action)).toEqual(["three", "two"]);
      const rest = await log.list({ organizationIds, before: page[1]!.id });
      expect(rest.map(({ action }) => action)).toEqual(["one"]);
      expect(await log.list({ organizationIds, projectId: "p" })).toHaveLength(1);
      expect(await log.list({ organizationIds, action: "one" })).toHaveLength(1);
      expect(await log.list({ organizationIds: [] })).toEqual([]);
    });

    it("hands each ended run over once, and again if sending failed", async () => {
      const queue = new TraceQueue(database.db);
      const { id } = await run(await newProject());
      const since = new Date(Date.now() - 60_000);
      const options = { since, limit: 1000 };
      await expect(
        queue.take(options, () => Promise.reject(new Error("Collector is down"))),
      ).rejects.toThrow("Collector is down");
      const sent: string[] = [];
      const send = async (runs: { id: string }[]) => void sent.push(...runs.map((one) => one.id));
      await queue.take(options, send);
      await queue.take(options, send);
      expect(sent.filter((one) => one === id)).toEqual([id]);
      expect(await queue.take({ since: new Date(Date.now() + 60_000), limit: 10 }, send)).toBe(0);
    });
  });
});
