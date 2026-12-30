import {
  BudgetExhaustedError,
  ApprovalClosedError,
  ApprovalNotFoundError,
  approvalStatuses,
  DEFAULT_EXECUTION_LIMIT,
  ExecutionNotFoundError,
  executionStatusSchema,
  isTerminalStatus,
} from "@agentweave/agent-core";
import type {
  AgentDefinition,
  AuditActor,
  ExecutionRecord,
  ExecutionStore,
  ProjectRecord,
} from "@agentweave/agent-core";
import { followExecution } from "@agentweave/agent-runtime";
import type { DurableRuntime } from "@agentweave/agent-runtime";
import { buildTrace } from "@agentweave/observability";
import type { ToolSource } from "@agentweave/tool-registry";
import { Hono } from "hono";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { AgentCatalog } from "./agent-catalog.js";
import { agentRoutes } from "./agent-routes.js";
import { ownAccountRoutes, signInRoutes, teamRoutes } from "./account-routes.js";
import type { AccountOptions } from "./account-routes.js";
import { ApiError, audit, BASE, bearerToken, fail, readBody, readQuery } from "./http.js";
import type { Caller, Env } from "./http.js";
import { conversationRoutes } from "./conversation-routes.js";
import type { ConversationOptions } from "./conversation-routes.js";
import { datasetRoutes, evaluationRunRoutes } from "./evaluation-routes.js";
import type { EvaluationOptions } from "./evaluation-routes.js";
import { auditRoutes, priceRoutes, spendingRoutes, usageQuerySchema } from "./governance-routes.js";
import type { GovernanceOptions } from "./governance-routes.js";
import { mcpRoutes } from "./mcp-routes.js";
import type { McpOptions } from "./mcp-routes.js";
import { memoryRoutes } from "./memory-routes.js";
import type { MemoryOptions } from "./memory-routes.js";
import { organizationRoutes } from "./organization-routes.js";
import { findProject } from "./project-access.js";
import { workflowRoutes, workflowRunRoutes } from "./workflow-routes.js";
import type { WorkflowOptions } from "./workflow-routes.js";

const MAX_BODY_BYTES = 1024 * 1024;

/** What belongs to one project. The stores must see nothing of the others. */
export interface ProjectServices {
  /** Agents that people edit. */
  managedAgents: AgentCatalog["managed"];
  /** All tools that agents can use. */
  tools: ToolSource;
  memory: MemoryOptions;
  conversations: ConversationOptions["conversations"];
  evaluations: EvaluationOptions;
  workflows: WorkflowOptions;
  store: ExecutionStore;
  runtime: Pick<DurableRuntime, "cancel" | "check" | "decide" | "launch" | "start">;
}

export interface ApiOptions {
  /** Agents defined in code. Every project has them. */
  agents: readonly AgentDefinition[];
  /** Ids of the model providers that agents can use. */
  providers: readonly string[];
  mcp: McpOptions;
  openProject: (projectId: string) => ProjectServices;
  /** Says whose key or session it is, or returns null if it is not valid. */
  verifyKey: (key: string) => Promise<Caller | null>;
  accounts: AccountOptions;
  governance: GovernanceOptions;
  /** Ends open event streams when aborted, so that the server can stop. Clients can reconnect. */
  shutdown?: AbortSignal;
  /** How often a silent event stream sends a comment, so that proxies keep it open. */
  keepAliveMs?: number;
}

const listSchema = z.strictObject({
  agentId: z.string().optional(),
  status: executionStatusSchema.optional(),
  /** Without evaluations, or only those. */
  unattended: z.stringbool({ truthy: ["true"], falsy: ["false"] }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(DEFAULT_EXECUTION_LIMIT),
});
const approvalListSchema = z.strictObject({
  executionId: z.string().optional(),
  status: z.enum(approvalStatuses).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(DEFAULT_EXECUTION_LIMIT),
});
const decisionSchema = z.strictObject({
  approved: z.boolean(),
  reason: z.string().trim().min(1).max(2000).optional(),
});
const sequenceSchema = z.string().regex(/^\d{1,9}$/);

/** The whole API. What concerns a project is passed on to an app that only knows that project. */
export function createApp(options: ApiOptions): Hono<Env> {
  const { mcp, openProject, verifyKey, accounts, governance } = options;
  const app = new Hono<Env>();
  answerErrors(app);

  app.get("/health", (c) => c.json({ ok: true }));

  app.use(
    `${BASE}/*`,
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c: Context) =>
        fail(c, 413, "body_too_large", "The request body is larger than 1 MiB."),
    }),
  );

  /** Writes down what a request has changed, whether or not it went well after that. */
  const recordAudit = async (c: Context<Env>, project: ProjectRecord | null) => {
    const notes = c.get("audit").splice(0);
    if (notes.length === 0) return;
    const caller = c.get("caller") as Caller | undefined;
    const actor: AuditActor = caller
      ? { type: caller.userId ? "user" : "api_key", id: caller.id, name: caller.name }
      : { type: "system", id: null, name: "Unknown" };
    const entries = notes.map((note) => ({
      actor,
      details: {},
      organizationId: project?.organizationId ?? null,
      projectId: project?.id ?? null,
      ...note,
    }));
    try {
      await governance.audit.record(entries);
    } catch (error) {
      // The change is made, so the answer must say so. The entries end up in the log at least.
      console.error("Could not write to the audit log.", JSON.stringify(entries), error);
    }
  };
  app.use(`${BASE}/*`, async (c: Context<Env>, next) => {
    c.set("audit", []);
    await next();
    await recordAudit(c, null);
  });
  app.route(`${BASE}/auth`, signInRoutes(accounts));

  app.use(`${BASE}/*`, async (c: Context<Env>, next) => {
    const key = bearerToken(c);
    const caller = key ? await verifyKey(key) : null;
    if (!caller) {
      c.header("WWW-Authenticate", "Bearer");
      return fail(c, 401, "unauthorized", 'Send a valid key as "Authorization: Bearer <key>".');
    }
    c.set("caller", caller);
    return next();
  });

  app.route(`${BASE}/me`, ownAccountRoutes(accounts));
  app.route(BASE, teamRoutes(accounts));
  app.route(`${BASE}/mcp-servers`, mcpRoutes(mcp));
  app.route(`${BASE}/organizations`, organizationRoutes(accounts.organizations));
  app.route(`${BASE}/organizations`, spendingRoutes(governance));
  app.route(`${BASE}/prices`, priceRoutes(governance));
  app.route(`${BASE}/audit-events`, auditRoutes(governance));

  const projectApps = new Map<string, Hono<Env>>();
  app.all(`${BASE}/*`, async (c: Context<Env>) => {
    const project = await findProject(c, (id) => accounts.organizations.getProject(id));
    let projectApp = projectApps.get(project.id);
    if (!projectApp) {
      projectApp = createProjectApp(project.id, openProject(project.id), options);
      projectApps.set(project.id, projectApp);
    }
    const response = await projectApp.fetch(c.req.raw, {
      caller: c.get("caller"),
      audit: c.get("audit"),
    });
    await recordAudit(c, project);
    return response;
  });

  return app;
}

function answerErrors(app: Hono<Env>): void {
  app.onError((error, c) => {
    if (error instanceof ApiError) return fail(c, error.status, error.code, error.message);
    if (error instanceof BudgetExhaustedError) return fail(c, 409, error.code, error.message);
    // The details may describe our own infrastructure, so callers do not get them.
    console.error(`${c.req.method} ${c.req.path} failed.`, error);
    return fail(c, 500, "internal_error", "Something went wrong on the server.");
  });
  app.notFound((c) => fail(c, 404, "not_found", "There is no such endpoint."));
}

function createProjectApp(
  projectId: string,
  services: ProjectServices,
  { agents, providers, governance, shutdown, keepAliveMs = 15_000 }: ApiOptions,
): Hono<Env> {
  const { managedAgents, tools, memory, conversations, evaluations, workflows, store, runtime } =
    services;
  const app = new Hono<Env>();
  answerErrors(app);
  app.use(async (c, next) => {
    // Passed on by the app above.
    const { caller, audit: notes } = c.env as Env["Variables"];
    c.set("caller", caller);
    c.set("audit", notes);
    return next();
  });

  app.get(`${BASE}/tools`, async (c) => {
    const all = await tools.list();
    return c.json({
      tools: all.map(({ name, description, permission = "allow" }) => ({
        name,
        description,
        permission,
      })),
    });
  });

  app.get(`${BASE}/providers`, (c) => c.json({ providers, embeddingProviders: memory.providers }));

  const catalog = new AgentCatalog(agents, managedAgents);
  app.route(`${BASE}/agents`, agentRoutes({ catalog, tools, providers, runtime }));

  app.route(`${BASE}/workflows`, workflowRoutes(workflows, catalog));
  app.route(`${BASE}/workflow-runs`, workflowRunRoutes(workflows));
  app.route(`${BASE}/conversations`, conversationRoutes({ conversations, runtime, catalog }));
  app.route(`${BASE}/memories`, memoryRoutes(memory));
  app.route(`${BASE}/datasets`, datasetRoutes(evaluations, catalog));
  app.route(`${BASE}/evaluation-runs`, evaluationRunRoutes(evaluations));

  /** With the budgets that limit the project, so that its members see why runs stop. */
  app.get(`${BASE}/usage`, async (c) => {
    const { days } = readQuery(c, usageQuerySchema);
    const [report, budgets] = await Promise.all([
      governance.usage.report({ projectId }, days),
      governance.budgets.listForProject(projectId),
    ]);
    return c.json({ ...report, budgets });
  });

  app.get(`${BASE}/executions`, async (c) => {
    const { agentId, status, unattended, limit } = readQuery(c, listSchema);
    const executions = await store.listExecutions({
      limit,
      ...(agentId !== undefined && { agentId }),
      ...(status !== undefined && { status }),
      ...(unattended !== undefined && { unattended }),
    });
    return c.json({ executions: executions.map(presentSummary) });
  });

  app.get(`${BASE}/executions/:id`, async (c) => {
    const execution = await store.getExecution(c.req.param("id"));
    return execution ? c.json(present(execution)) : executionNotFound(c);
  });

  app.get(`${BASE}/executions/:id/trace`, async (c) => {
    const execution = await store.getExecution(c.req.param("id"));
    if (!execution) return executionNotFound(c);
    return c.json(buildTrace(execution, await store.listEvents(execution.id)));
  });

  app.post(`${BASE}/executions/:id/cancel`, async (c) => {
    const id = c.req.param("id");
    const execution = await store.getExecution(id);
    if (!execution) return executionNotFound(c);
    if (!isTerminalStatus(execution.status)) {
      if (!execution.durable) {
        return fail(
          c,
          409,
          "not_cancellable",
          "This execution runs inside another process, and only that process can cancel it.",
        );
      }
      await runtime.cancel(id, "Cancelled through the API");
      audit(c, "run.cancelled", id);
    }
    // It may have finished first, so the response says how it really ended.
    const ended = await store.getExecution(id);
    if (!ended) throw new ExecutionNotFoundError(id);
    return c.json(present(ended));
  });

  app.get(`${BASE}/approvals`, async (c) => {
    const { executionId, status, limit } = readQuery(c, approvalListSchema);
    const approvals = await store.listApprovals({
      limit,
      ...(executionId !== undefined && { executionId }),
      ...(status !== undefined && { status }),
    });
    return c.json({ approvals });
  });

  app.post(`${BASE}/approvals/:id/decision`, async (c) => {
    const { approved, reason } = await readBody(c, decisionSchema);
    try {
      const approval = await runtime.decide(c.req.param("id"), {
        approved,
        decidedBy: c.get("caller").name,
        ...(reason !== undefined && { reason }),
      });
      const { executionId, toolName } = approval;
      const action = approved ? "approval.approved" : "approval.rejected";
      audit(c, action, approval.id, { executionId, toolName });
      return c.json(approval);
    } catch (error) {
      if (error instanceof ApprovalNotFoundError) return fail(c, 404, error.code, error.message);
      if (error instanceof ApprovalClosedError) return fail(c, 409, error.code, error.message);
      throw error;
    }
  });

  app.get(`${BASE}/executions/:id/events`, async (c) => {
    // A client that reconnects by itself sends the header, and repeats its first URL.
    const cursor = c.req.header("last-event-id") || c.req.query("after") || "0";
    if (!sequenceSchema.safeParse(cursor).success) {
      return fail(c, 400, "invalid_request", "Continue from the id of an event, such as 12.");
    }
    const afterSequence = Number(cursor);
    const id = c.req.param("id");
    const execution = await store.getExecution(id);
    if (!execution) return executionNotFound(c);
    if (isTerminalStatus(execution.status) && afterSequence >= execution.lastSequence) {
      // Tells clients that reconnect by themselves to stop.
      return c.body(null, 204);
    }

    // Some proxies hold back responses until they are complete.
    c.header("X-Accel-Buffering", "no");
    return streamSSE(c, async (stream) => {
      const disconnected = new AbortController();
      stream.onAbort(() => disconnected.abort());
      const abortSignal = AbortSignal.any([disconnected.signal, ...(shutdown ? [shutdown] : [])]);
      const keepAlive = setInterval(() => void stream.write(": keep-alive\n\n"), keepAliveMs);
      try {
        for await (const event of followExecution(store, id, { afterSequence, abortSignal })) {
          if (abortSignal.aborted) break;
          await stream.writeSSE({
            id: String(event.sequence),
            event: event.type,
            data: JSON.stringify(event),
          });
        }
      } finally {
        clearInterval(keepAlive);
      }
    });
  });

  return app;
}

/** For lists: leaves out what can be large. */
function presentSummary(execution: ExecutionRecord) {
  const { output: _output, metadata: _metadata, input, ...summary } = present(execution);
  return { ...summary, input: { prompt: input.prompt } };
}

/** Leaves out the agent's definition, because its instructions may not be meant for callers. */
function present(execution: ExecutionRecord) {
  const { id, agentId, agentVersion, status, input, output, error, metadata, usage, cost } =
    execution;
  const { createdAt, startedAt, completedAt } = execution;
  return {
    id,
    agentId,
    agentVersion,
    status,
    input,
    output,
    error,
    metadata,
    usage,
    cost,
    createdAt,
    startedAt,
    completedAt,
  };
}

function executionNotFound(c: Context) {
  return fail(c, 404, "execution_not_found", "There is no such execution.");
}
