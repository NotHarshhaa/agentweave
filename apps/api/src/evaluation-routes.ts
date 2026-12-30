import {
  agentDefinitionSchema,
  compareEvaluations,
  datasetSchema,
  DEFAULT_EXECUTION_LIMIT,
} from "@agentweave/agent-core";
import type { EvaluationRuntime } from "@agentweave/agent-runtime";
import type { DatasetStore, EvaluationRunStore } from "@agentweave/database";
import { UnknownProviderError } from "@agentweave/providers";
import { Hono } from "hono";
import { z } from "zod";
import type { AgentCatalog } from "./agent-catalog.js";
import { ApiError, audit, BASE, explainMissingTools, readBody, readQuery } from "./http.js";
import type { Env } from "./http.js";

export interface EvaluationOptions {
  datasets: Pick<DatasetStore, "create" | "delete" | "get" | "list" | "update">;
  runs: Pick<EvaluationRunStore, "findBaseline" | "get" | "list">;
  runtime: Pick<EvaluationRuntime, "cancel" | "start">;
}

const startSchema = z.strictObject({
  agentId: agentDefinitionSchema.shape.id,
  /** Tests the draft instead of the published version. */
  draft: z.boolean().default(false),
});
const listSchema = z.strictObject({
  datasetId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(DEFAULT_EXECUTION_LIMIT),
});
const comparisonSchema = z.strictObject({ baseline: z.string().optional() });

const datasetNotFound = () => new ApiError(404, "dataset_not_found", "There is no such dataset.");
const runNotFound = () =>
  new ApiError(404, "evaluation_run_not_found", "There is no such evaluation run.");

/** Edits datasets, and tests agents with them. */
export function datasetRoutes(
  { datasets, runtime }: EvaluationOptions,
  catalog: AgentCatalog,
): Hono<Env> {
  const app = new Hono<Env>();

  app.get("/", async (c) => {
    const all = await datasets.list();
    return c.json({
      datasets: all.map(({ definition: { cases, ...definition }, ...dataset }) => ({
        ...dataset,
        name: definition.name,
        description: definition.description,
        caseCount: cases.length,
      })),
    });
  });

  app.get("/:id", async (c) => c.json(await find(c.req.param("id"))));

  app.post("/", async (c) => {
    const definition = await readBody(c, datasetSchema);
    const created = await datasets.create(definition, c.get("caller").name);
    if (!created) {
      throw new ApiError(409, "id_taken", `There is already a dataset "${definition.id}".`);
    }
    audit(c, "dataset.created", created.id);
    return c.json(created, 201);
  });

  app.put("/:id", async (c) => {
    const { id } = await find(c.req.param("id"));
    const definition = await readBody(c, datasetSchema);
    if (definition.id !== id) {
      throw new ApiError(400, "invalid_request", "The id of a dataset cannot change.");
    }
    const updated = await datasets.update(definition);
    if (!updated) throw datasetNotFound();
    audit(c, "dataset.updated", id);
    return c.json(updated);
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    if (!(await datasets.delete(id))) throw datasetNotFound();
    audit(c, "dataset.deleted", id);
    return c.body(null, 204);
  });

  app.post("/:id/runs", async (c) => {
    const { definition: dataset } = await find(c.req.param("id"));
    const { agentId, draft } = await readBody(c, startSchema);
    const entry = await catalog.get(agentId);
    if (!entry) throw new ApiError(404, "agent_not_found", "There is no such agent.");
    const agent = draft && entry.managed ? { agent: entry.managed.draft, draft } : entry.runnable;
    if (!agent) throw new ApiError(409, "not_published", "This agent is not published yet.");
    const startedBy = c.get("caller").name;
    try {
      const runId = await explainMissingTools(409, () =>
        runtime.start({ dataset, ...agent, startedBy }),
      );
      c.header("Location", `${BASE}/evaluation-runs/${runId}`);
      return c.json({ runId, status: "running" }, 202);
    } catch (error) {
      // The judge's, or that of an agent whose provider was removed.
      if (error instanceof UnknownProviderError) throw new ApiError(409, error.code, error.message);
      throw error;
    }
  });

  async function find(id: string) {
    const dataset = await datasets.get(id);
    if (!dataset) throw datasetNotFound();
    return dataset;
  }

  return app;
}

/** Shows, compares and cancels evaluation runs. */
export function evaluationRunRoutes({ runs, runtime }: EvaluationOptions): Hono<Env> {
  const app = new Hono<Env>();

  app.get("/", async (c) => c.json({ runs: await runs.list(readQuery(c, listSchema)) }));

  app.get("/:id", async (c) => c.json(await find(c.req.param("id"))));

  /** With the run before it, unless the caller names another. */
  app.get("/:id/comparison", async (c) => {
    const run = await find(c.req.param("id"));
    const { baseline: id } = readQuery(c, comparisonSchema);
    const baseline = id === undefined ? await runs.findBaseline(run) : await find(id);
    if (baseline && baseline.datasetId !== run.datasetId) {
      throw new ApiError(400, "invalid_request", "These runs are of different datasets.");
    }
    return c.json({ comparison: baseline && compareEvaluations(baseline, run) });
  });

  app.post("/:id/cancel", async (c) => {
    const id = c.req.param("id");
    await find(id);
    await runtime.cancel(id);
    audit(c, "evaluation_run.cancelled", id);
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
