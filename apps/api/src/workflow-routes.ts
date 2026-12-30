import {
  DEFAULT_EXECUTION_LIMIT,
  executionInputSchema,
  workflowDefinitionSchema,
} from "@agentweave/agent-core";
import type { WorkflowAgents, WorkflowDefinition } from "@agentweave/agent-core";
import type { WorkflowRuntime } from "@agentweave/agent-runtime";
import type { WorkflowRunStore, WorkflowStore } from "@agentweave/database";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import type { AgentCatalog } from "./agent-catalog.js";
import { ApiError, audit, BASE, explainMissingTools, readBody, readQuery } from "./http.js";
import type { Env } from "./http.js";

export interface WorkflowOptions {
  store: Pick<WorkflowStore, "create" | "delete" | "get" | "list" | "update">;
  runs: Pick<WorkflowRunStore, "get" | "list">;
  runtime: Pick<WorkflowRuntime, "cancel" | "start">;
}

const startSchema = z.strictObject({ input: executionInputSchema });
const listSchema = z.strictObject({
  workflowId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(DEFAULT_EXECUTION_LIMIT),
});

const workflowNotFound = () =>
  new ApiError(404, "workflow_not_found", "There is no such workflow.");
const runNotFound = () =>
  new ApiError(404, "workflow_run_not_found", "There is no such workflow run.");

/** Edits and starts workflows. */
export function workflowRoutes(
  { store, runtime }: WorkflowOptions,
  catalog: AgentCatalog,
): Hono<Env> {
  const app = new Hono<Env>();

  app.get("/", async (c) => c.json({ workflows: await store.list() }));

  app.get("/:id", async (c) => c.json(await find(c)));

  app.post("/", async (c) => {
    const definition = await readDefinition(c);
    const created = await store.create(definition, c.get("caller").name);
    if (!created) {
      throw new ApiError(409, "id_taken", `There is already a workflow "${definition.id}".`);
    }
    audit(c, "workflow.created", created.id);
    return c.json(created, 201);
  });

  app.put("/:id", async (c) => {
    const { id } = await find(c);
    const definition = await readDefinition(c);
    if (definition.id !== id) {
      throw new ApiError(400, "invalid_request", "The id of a workflow cannot change.");
    }
    const updated = await store.update(definition);
    if (!updated) throw workflowNotFound();
    audit(c, "workflow.updated", id);
    return c.json(updated);
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    if (!(await store.delete(id))) throw workflowNotFound();
    audit(c, "workflow.deleted", id);
    return c.body(null, 204);
  });

  app.post("/:id/runs", async (c) => {
    const { definition } = await find(c);
    const { input } = await readBody(c, startSchema);
    const agents: WorkflowAgents = {};
    for (const step of definition.steps) {
      const entry = await catalog.get(step.agent);
      if (!entry?.runnable) {
        const message = `Step "${step.id}" needs the agent "${step.agent}", which ${
          entry ? "is not published yet" : "does not exist"
        }.`;
        throw new ApiError(409, "agent_not_available", message);
      }
      agents[step.id] = entry.runnable;
    }
    const startedBy = c.get("caller").name;
    const runId = await explainMissingTools(409, () =>
      runtime.start({ definition, agents, input, startedBy }),
    );
    c.header("Location", `${BASE}/workflow-runs/${runId}`);
    return c.json({ runId, status: "running" }, 202);
  });

  async function find(c: Context) {
    const workflow = await store.get(c.req.param("id") ?? "");
    if (!workflow) throw workflowNotFound();
    return workflow;
  }

  async function readDefinition(c: Context): Promise<WorkflowDefinition> {
    const definition = await readBody(c, workflowDefinitionSchema);
    for (const { id, agent } of definition.steps) {
      if (await catalog.get(agent)) continue;
      const message = `Step "${id}" needs the agent "${agent}", which does not exist.`;
      throw new ApiError(400, "agent_not_found", message);
    }
    return definition;
  }

  return app;
}

/** Shows and cancels the runs of workflows. */
export function workflowRunRoutes({ runs, runtime }: WorkflowOptions): Hono<Env> {
  const app = new Hono<Env>();

  app.get("/", async (c) => c.json({ runs: await runs.list(readQuery(c, listSchema)) }));

  app.get("/:id", async (c) => c.json(await find(c.req.param("id"))));

  app.post("/:id/cancel", async (c) => {
    const id = c.req.param("id");
    await find(id);
    await runtime.cancel(id);
    audit(c, "workflow_run.cancelled", id);
    // It may have ended first, so the response says how it really ended.
    return c.json(await find(id));
  });

  async function find(id: string) {
    const run = await runs.get(id);
    if (!run) throw runNotFound();
    return run;
  }

  return app;
}
