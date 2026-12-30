import { isDeepStrictEqual } from "node:util";
import {
  agentDefinitionSchema,
  executionInputSchema,
  JUDGE_AGENT_ID,
} from "@agentweave/agent-core";
import type { AgentDefinition } from "@agentweave/agent-core";
import type { DurableRuntime } from "@agentweave/agent-runtime";
import { toolPermission } from "@agentweave/tool-registry";
import type { AgentTool, ToolSource } from "@agentweave/tool-registry";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import type { AgentCatalog, CatalogEntry } from "./agent-catalog.js";
import { ApiError, audit, BASE, explainMissingTools, readBody } from "./http.js";
import type { Env } from "./http.js";

export interface AgentRoutesOptions {
  catalog: AgentCatalog;
  tools: ToolSource;
  /** Ids of the model providers that agents can use. */
  providers: readonly string[];
  runtime: Pick<DurableRuntime, "start">;
}

const startSchema = z.strictObject({
  input: executionInputSchema,
  metadata: z.record(z.string(), z.json()).default({}),
});
const playgroundSchema = z.strictObject({ input: executionInputSchema });

const agentNotFound = () => new ApiError(404, "agent_not_found", "There is no such agent.");

/** Lists, runs and edits agents. */
export function agentRoutes({ catalog, tools, providers, runtime }: AgentRoutesOptions): Hono<Env> {
  const app = new Hono<Env>();

  app.get("/", async (c) => {
    const known = await toolsByName();
    return c.json({ agents: (await catalog.list()).map((entry) => presentAgent(entry, known)) });
  });

  app.get("/:id", async (c) =>
    c.json(presentAgent(await find(c.req.param("id")), await toolsByName())),
  );

  app.post("/:id/executions", async (c) => {
    const { runnable } = await find(c.req.param("id"));
    if (!runnable) throw new ApiError(409, "not_published", "This agent is not published yet.");
    const request = await readBody(c, startSchema);
    return started(c, { ...runnable, ...request });
  });

  app.post("/", async (c) => {
    const definition = await readDefinition(c);
    const taken = new ApiError(409, "id_taken", `There is already an agent "${definition.id}".`);
    if (catalog.isInCode(definition.id) || definition.id === JUDGE_AGENT_ID) throw taken;
    const created = await catalog.managed.create(definition, c.get("caller").name);
    if (!created) throw taken;
    audit(c, "agent.created", created.id);
    return c.json(created, 201);
  });

  /** With the instructions, which the other addresses leave out. */
  app.get("/:id/draft", async (c) => c.json(await findManaged(c.req.param("id"))));

  app.put("/:id/draft", async (c) => {
    const { id } = await findManaged(c.req.param("id"));
    const definition = await readDefinition(c);
    if (definition.id !== id) {
      throw new ApiError(400, "invalid_request", "The id of an agent cannot change.");
    }
    const updated = await catalog.managed.updateDraft(definition);
    if (!updated) throw agentNotFound();
    audit(c, "agent.draft_saved", id);
    return c.json(updated);
  });

  app.post("/:id/publish", async (c) => {
    const { id, draft } = await findManaged(c.req.param("id"));
    // Its tools may be gone since the draft was saved.
    await checkDefinition(draft);
    const published = await catalog.managed.publish(id);
    if (!published) throw agentNotFound();
    audit(c, "agent.published", id, { version: published.published?.version ?? null });
    return c.json(published);
  });

  app.get("/:id/versions", async (c) => {
    const { id } = await findManaged(c.req.param("id"));
    return c.json({ versions: await catalog.managed.listVersions(id) });
  });

  /** Runs the draft, whether or not it is published. */
  app.post("/:id/playground", async (c) => {
    const { draft } = await findManaged(c.req.param("id"));
    const { input } = await readBody(c, playgroundSchema);
    return started(c, { agent: draft, input, metadata: { source: "playground" } });
  });

  app.delete("/:id", async (c) => {
    const { id } = await findManaged(c.req.param("id"));
    if (!(await catalog.managed.delete(id))) throw agentNotFound();
    audit(c, "agent.deleted", id);
    return c.body(null, 204);
  });

  async function find(id: string): Promise<CatalogEntry> {
    const entry = await catalog.get(id);
    if (!entry) throw agentNotFound();
    return entry;
  }

  async function findManaged(id: string) {
    const { managed } = await find(id);
    if (!managed) {
      throw new ApiError(409, "defined_in_code", "This agent is defined in code. Change it there.");
    }
    return managed;
  }

  async function readDefinition(c: Context): Promise<AgentDefinition> {
    const definition = await readBody(c, agentDefinitionSchema);
    await checkDefinition(definition);
    return definition;
  }

  async function checkDefinition({ model, tools: names }: AgentDefinition): Promise<void> {
    if (!providers.includes(model.provider)) {
      const message = `There is no provider "${model.provider}". Use one of: ${providers.join(", ")}.`;
      throw new ApiError(400, "unknown_provider", message);
    }
    await explainMissingTools(400, async () => tools.resolve(names));
  }

  async function started(c: Context, request: Parameters<typeof runtime.start>[0]) {
    // An MCP server may have been removed, or no longer offer the tool.
    const executionId = await explainMissingTools(409, () => runtime.start(request));
    const url = `${BASE}/executions/${executionId}`;
    c.header("Location", url);
    return c.json({ executionId, status: "queued", streamUrl: `${url}/events` }, 202);
  }

  async function toolsByName() {
    return new Map((await tools.list()).map((tool) => [tool.name, tool]));
  }

  return app;
}

/** Leaves out the instructions, because they may not be meant for callers. */
function presentAgent(entry: CatalogEntry, known: ReadonlyMap<string, AgentTool>) {
  const { definition, managed } = entry;
  const { id, name, description, model, execution } = definition;
  return {
    id,
    name,
    description,
    model,
    tools: definition.tools.map((toolName) => {
      const tool = known.get(toolName);
      return tool
        ? {
            name: toolName,
            description: tool.description,
            permission: toolPermission(definition, tool),
            available: true,
          }
        : { name: toolName, description: "", permission: "deny", available: false };
    }),
    limits: execution,
    source: managed ? "managed" : "code",
    published: entry.runnable !== null,
    publishedVersion: managed?.published?.version ?? null,
    /** Whether there are changes that only the playground runs. */
    hasDraft: managed !== null && !isDeepStrictEqual(managed.draft, managed.published?.definition),
  };
}
