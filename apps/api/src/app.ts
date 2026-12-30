import {
  ApprovalClosedError,
  ApprovalNotFoundError,
  approvalStatuses,
  DEFAULT_EXECUTION_LIMIT,
  ExecutionNotFoundError,
  executionStatusSchema,
  isTerminalStatus,
} from "@agentweave/agent-core";
import type { AgentDefinition, ExecutionRecord, ExecutionStore } from "@agentweave/agent-core";
import { followExecution } from "@agentweave/agent-runtime";
import type { DurableRuntime } from "@agentweave/agent-runtime";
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
import { ApiError, BASE, bearerToken, fail, readBody, readQuery } from "./http.js";
import type { Caller, Env } from "./http.js";
import { mcpRoutes } from "./mcp-routes.js";
import type { McpOptions } from "./mcp-routes.js";
import { workflowRoutes, workflowRunRoutes } from "./workflow-routes.js";
import type { WorkflowOptions } from "./workflow-routes.js";

const MAX_BODY_BYTES = 1024 * 1024;

export interface ApiOptions {
  /** Agents defined in code. */
  agents: readonly AgentDefinition[];
  /** Agents that people edit. */
  managedAgents: AgentCatalog["managed"];
  /** Ids of the model providers that agents can use. */
  providers: readonly string[];
  /** All tools that agents can use. */
  tools: ToolSource;
  mcp: McpOptions;
  workflows: WorkflowOptions;
  store: ExecutionStore;
  runtime: Pick<DurableRuntime, "start" | "cancel" | "decide">;
  /** Says whose key it is, or returns null if it is not valid. */
  verifyKey: (key: string) => Promise<Caller | null>;
  accounts: AccountOptions;
  /** Ends open event streams when aborted, so that the server can stop. Clients can reconnect. */
  shutdown?: AbortSignal;
  /** How often a silent event stream sends a comment, so that proxies keep it open. */
  keepAliveMs?: number;
}

const listSchema = z.strictObject({
  agentId: z.string().optional(),
  status: executionStatusSchema.optional(),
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

export function createApp({
  agents,
  managedAgents,
  providers,
  tools,
  mcp,
  workflows,
  store,
  runtime,
  verifyKey,
  accounts,
  shutdown,
  keepAliveMs = 15_000,
}: ApiOptions): Hono<Env> {
  const app = new Hono<Env>();

  app.onError((error, c) => {
    if (error instanceof ApiError) return fail(c, error.status, error.code, error.message);
    // The details may describe our own infrastructure, so callers do not get them.
    console.error(`${c.req.method} ${c.req.path} failed.`, error);
    return fail(c, 500, "internal_error", "Something went wrong on the server.");
  });
  app.notFound((c) => fail(c, 404, "not_found", "There is no such endpoint."));

  app.get("/health", (c) => c.json({ ok: true }));

  app.use(
    `${BASE}/*`,
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c: Context) =>
        fail(c, 413, "body_too_large", "The request body is larger than 1 MiB."),
    }),
  );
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

  app.get(`${BASE}/providers`, (c) => c.json({ providers }));

  const catalog = new AgentCatalog(agents, managedAgents);
  app.route(`${BASE}/agents`, agentRoutes({ catalog, tools, providers, runtime }));

  app.route(`${BASE}/workflows`, workflowRoutes(workflows, catalog));
  app.route(`${BASE}/workflow-runs`, workflowRunRoutes(workflows));

  app.get(`${BASE}/executions`, async (c) => {
    const { agentId, status, limit } = readQuery(c, listSchema);
    const executions = await store.listExecutions({
      limit,
      ...(agentId !== undefined && { agentId }),
      ...(status !== undefined && { status }),
    });
    return c.json({ executions: executions.map(presentSummary) });
  });

  app.get(`${BASE}/executions/:id`, async (c) => {
    const execution = await store.getExecution(c.req.param("id"));
    return execution ? c.json(present(execution)) : executionNotFound(c);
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

/** For lists: leaves out the output and metadata, which can be large. */
function presentSummary(execution: ExecutionRecord) {
  const { output: _output, metadata: _metadata, ...summary } = present(execution);
  return summary;
}

/** Leaves out the agent's definition, because its instructions may not be meant for callers. */
function present(execution: ExecutionRecord) {
  const { id, agentId, agentVersion, status, input, output, error, metadata, usage } = execution;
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
    createdAt,
    startedAt,
    completedAt,
  };
}

function executionNotFound(c: Context) {
  return fail(c, 404, "execution_not_found", "There is no such execution.");
}
