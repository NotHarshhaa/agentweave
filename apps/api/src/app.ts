import {
  DEFAULT_EXECUTION_LIMIT,
  executionInputSchema,
  ExecutionNotFoundError,
  executionStatusSchema,
  isTerminalStatus,
} from "@agentweave/agent-core";
import type { AgentDefinition, ExecutionRecord, ExecutionStore } from "@agentweave/agent-core";
import { followExecution } from "@agentweave/agent-runtime";
import type { DurableRuntime } from "@agentweave/agent-runtime";
import type { ToolRegistry } from "@agentweave/tool-registry";
import { Hono } from "hono";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { streamSSE } from "hono/streaming";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";

const MAX_BODY_BYTES = 1024 * 1024;
const BASE = "/api/v1";

export interface ApiOptions {
  /** The agents that callers may start. */
  agents: readonly AgentDefinition[];
  /** Describes the agents' tools to callers. */
  tools: Pick<ToolRegistry, "resolve">;
  store: ExecutionStore;
  runtime: Pick<DurableRuntime, "start" | "cancel">;
  verifyKey: (key: string) => Promise<boolean>;
  /** Ends open event streams when aborted, so that the server can stop. Clients can reconnect. */
  shutdown?: AbortSignal;
  /** How often a silent event stream sends a comment, so that proxies keep it open. */
  keepAliveMs?: number;
}

const startSchema = z.strictObject({
  input: executionInputSchema,
  metadata: z.record(z.string(), z.json()).default({}),
});
const listSchema = z.strictObject({
  agentId: z.string().optional(),
  status: executionStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(DEFAULT_EXECUTION_LIMIT),
});
const sequenceSchema = z.string().regex(/^\d{1,9}$/);

export function createApp({
  agents,
  tools,
  store,
  runtime,
  verifyKey,
  shutdown,
  keepAliveMs = 15_000,
}: ApiOptions): Hono {
  const agentsById = new Map(agents.map((agent) => [agent.id, agent]));
  const app = new Hono();

  app.onError((error, c) => {
    // The details may describe our own infrastructure, so callers do not get them.
    console.error(`${c.req.method} ${c.req.path} failed.`, error);
    return fail(c, 500, "internal_error", "Something went wrong on the server.");
  });
  app.notFound((c) => fail(c, 404, "not_found", "There is no such endpoint."));

  app.get("/health", (c) => c.json({ ok: true }));

  app.use(`${BASE}/*`, async (c: Context, next) => {
    const key = /^Bearer +(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
    if (!key || !(await verifyKey(key))) {
      c.header("WWW-Authenticate", "Bearer");
      return fail(c, 401, "unauthorized", 'Send a valid key as "Authorization: Bearer <key>".');
    }
    return next();
  });
  app.use(
    `${BASE}/*`,
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c: Context) =>
        fail(c, 413, "body_too_large", "The request body is larger than 1 MiB."),
    }),
  );

  app.get(`${BASE}/agents`, (c) =>
    c.json({ agents: agents.map((agent) => presentAgent(agent, tools)) }),
  );

  app.get(`${BASE}/agents/:id`, (c) => {
    const agent = agentsById.get(c.req.param("id"));
    return agent
      ? c.json(presentAgent(agent, tools))
      : fail(c, 404, "agent_not_found", "There is no such agent.");
  });

  app.post(`${BASE}/agents/:id/executions`, async (c) => {
    const agent = agentsById.get(c.req.param("id"));
    if (!agent) return fail(c, 404, "agent_not_found", "There is no such agent.");

    const body: unknown = await c.req.json().catch(() => undefined);
    if (body === undefined) return fail(c, 400, "invalid_request", "The body must be JSON.");
    const request = startSchema.safeParse(body);
    if (!request.success) {
      return fail(c, 400, "invalid_request", z.prettifyError(request.error));
    }

    const executionId = await runtime.start({ agent, ...request.data });
    const url = `${BASE}/executions/${executionId}`;
    c.header("Location", url);
    return c.json({ executionId, status: "queued", streamUrl: `${url}/events` }, 202);
  });

  app.get(`${BASE}/executions`, async (c) => {
    const query = listSchema.safeParse(c.req.query());
    if (!query.success) return fail(c, 400, "invalid_request", z.prettifyError(query.error));
    const { agentId, status, limit } = query.data;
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

/** Leaves out the instructions, because they may not be meant for callers. */
function presentAgent(agent: AgentDefinition, tools: ApiOptions["tools"]) {
  const { id, name, description, model, execution } = agent;
  return {
    id,
    name,
    description,
    model,
    tools: tools.resolve(agent.tools).map((tool) => ({
      name: tool.name,
      description: tool.description,
    })),
    limits: execution,
  };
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

function fail(c: Context, status: ContentfulStatusCode, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

function executionNotFound(c: Context) {
  return fail(c, 404, "execution_not_found", "There is no such execution.");
}
