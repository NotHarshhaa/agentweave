import { agentDefinitionSchema, DEFAULT_EXECUTION_LIMIT } from "@agentweave/agent-core";
import type { DurableRuntime } from "@agentweave/agent-runtime";
import type { ConversationStore } from "@agentweave/database";
import { Hono } from "hono";
import { z } from "zod";
import type { AgentCatalog } from "./agent-catalog.js";
import { ApiError, audit, BASE, explainMissingTools, readBody, readQuery } from "./http.js";
import type { Env } from "./http.js";

export interface ConversationOptions {
  conversations: Pick<ConversationStore, "addTurn" | "create" | "delete" | "get" | "list">;
  runtime: Pick<DurableRuntime, "check" | "launch">;
  catalog: AgentCatalog;
}

const createSchema = z.strictObject({ agentId: agentDefinitionSchema.shape.id });
const messageSchema = z.strictObject({ prompt: z.string().trim().min(1).max(100_000) });
const listSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(DEFAULT_EXECUTION_LIMIT),
});

const notFound = () =>
  new ApiError(404, "conversation_not_found", "There is no such conversation.");

/** Conversations, in which an agent remembers what was said before. */
export function conversationRoutes({
  conversations,
  runtime,
  catalog,
}: ConversationOptions): Hono<Env> {
  const app = new Hono<Env>();

  app.get("/", async (c) =>
    c.json({ conversations: await conversations.list(readQuery(c, listSchema).limit) }),
  );

  app.post("/", async (c) => {
    const { agentId } = await readBody(c, createSchema);
    await findRunnable(agentId);
    return c.json(await conversations.create(agentId, c.get("caller").name), 201);
  });

  app.get("/:id", async (c) => {
    const conversation = await conversations.get(c.req.param("id"));
    if (!conversation) throw notFound();
    return c.json(conversation);
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    if (!(await conversations.delete(id))) throw notFound();
    audit(c, "conversation.deleted", id);
    return c.body(null, 204);
  });

  /** Answers with the agent as it is published now, even if it has changed since the last message. */
  app.post("/:id/messages", async (c) => {
    const conversationId = c.req.param("id");
    const { prompt } = await readBody(c, messageSchema);
    const conversation = await conversations.get(conversationId);
    if (!conversation) throw notFound();
    const runnable = await findRunnable(conversation.agentId);
    const agent = await explainMissingTools(409, () => runtime.check(runnable.agent));

    const turn = await conversations.addTurn({
      conversationId,
      prompt,
      ...runnable,
      agent,
    });
    if (turn === null) throw notFound();
    if (turn === "busy") {
      const message = "The agent is still answering the last message.";
      throw new ApiError(409, "conversation_busy", message);
    }
    const { executionId } = turn;
    await runtime.launch(executionId);
    const streamUrl = `${BASE}/executions/${executionId}/events`;
    return c.json({ executionId, status: "queued", streamUrl }, 202);
  });

  async function findRunnable(agentId: string) {
    const entry = await catalog.get(agentId);
    if (!entry) throw new ApiError(404, "agent_not_found", "There is no such agent.");
    if (!entry.runnable) {
      throw new ApiError(409, "not_published", "This agent is not published yet.");
    }
    return entry.runnable;
  }

  return app;
}
