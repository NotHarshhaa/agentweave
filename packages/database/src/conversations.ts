import { randomUUID } from "node:crypto";
import { buildHistory, isTerminalStatus, MAX_HISTORY_TURNS } from "@agentweave/agent-core";
import type {
  ConversationRecord,
  ConversationSummary,
  ConversationTurnRecord,
  NewExecution,
} from "@agentweave/agent-core";
import { and, desc, eq, getTableColumns } from "drizzle-orm";
import type { Database } from "./client.js";
import { PostgresExecutionStore } from "./execution-store.js";
import { conversations, conversationTurns, executions } from "./schema.js";
import { storable } from "./storable.js";
import { isUuid } from "./uuid.js";

export interface NewTurn extends Pick<NewExecution, "agent" | "agentVersion"> {
  conversationId: string;
  prompt: string;
}

const TITLE_LENGTH = 80;

const { projectId: _projectId, ...columns } = getTableColumns(conversations);

/** The conversations of one project. Each message is answered by an execution of its own. */
export class ConversationStore {
  readonly #db: Database;
  readonly #projectId: string;

  constructor(db: Database, projectId: string) {
    this.#db = db;
    this.#projectId = projectId;
  }

  async create(agentId: string, createdBy: string): Promise<ConversationRecord> {
    const [created] = await this.#db
      .insert(conversations)
      .values({ id: randomUUID(), projectId: this.#projectId, agentId, title: "", createdBy })
      .returning(columns);
    return { ...created!, turns: [] };
  }

  async get(id: string): Promise<ConversationRecord | null> {
    if (!isUuid(id)) return null;
    const [found] = await this.#db.select(columns).from(conversations).where(this.#is(id));
    return found ? { ...found, turns: await readTurns(this.#db, id) } : null;
  }

  /** The most recently used first. */
  async list(limit = 50): Promise<ConversationSummary[]> {
    return this.#db
      .select(columns)
      .from(conversations)
      .where(eq(conversations.projectId, this.#projectId))
      .orderBy(desc(conversations.updatedAt))
      .limit(limit);
  }

  /** Its executions stay. */
  async delete(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const deleted = await this.#db
      .delete(conversations)
      .where(this.#is(id))
      .returning({ id: conversations.id });
    return deleted.length > 0;
  }

  /**
   * Records a message and the execution that will answer it, and returns its id. Returns
   * "busy" while the agent still answers the last one, because the next answer depends on it.
   */
  async addTurn({
    conversationId,
    prompt,
    ...agent
  }: NewTurn): Promise<{ executionId: string } | "busy" | null> {
    if (!isUuid(conversationId)) return null;
    return this.#db.transaction(async (tx) => {
      const [conversation] = await tx
        .select()
        .from(conversations)
        .where(this.#is(conversationId))
        .for("update");
      if (!conversation) return null;
      const turns = await readTurns(tx, conversationId, 2 * MAX_HISTORY_TURNS);
      const last = turns.at(-1);
      if (last && !isTerminalStatus(last.status)) return "busy";

      const history = buildHistory(turns);
      const { id } = await new PostgresExecutionStore(tx, this.#projectId).createExecution({
        id: randomUUID(),
        ...agent,
        input: { prompt, ...(history.length > 0 && { history }) },
        metadata: { source: "conversation", conversationId },
        durable: true,
      });
      const position = (last?.position ?? 0) + 1;
      await tx.insert(conversationTurns).values({ conversationId, position, executionId: id });
      await tx
        .update(conversations)
        .set({ updatedAt: new Date(), ...(!conversation.title && { title: titleOf(prompt) }) })
        .where(eq(conversations.id, conversationId));
      return { executionId: id };
    });
  }

  #is(id: string) {
    return and(eq(conversations.projectId, this.#projectId), eq(conversations.id, id));
  }
}

/** Oldest first. With a limit, only the latest ones. */
async function readTurns(
  db: Database,
  conversationId: string,
  limit = 10_000,
): Promise<(ConversationTurnRecord & { position: number })[]> {
  const rows = await db
    .select({
      position: conversationTurns.position,
      executionId: executions.id,
      input: executions.input,
      status: executions.status,
      output: executions.output,
      error: executions.error,
      createdAt: executions.createdAt,
    })
    .from(conversationTurns)
    .innerJoin(executions, eq(executions.id, conversationTurns.executionId))
    .where(eq(conversationTurns.conversationId, conversationId))
    .orderBy(desc(conversationTurns.position))
    .limit(limit);
  return rows
    .map(({ input, output, ...turn }) => ({
      ...turn,
      prompt: input.prompt,
      output: output?.text ?? null,
    }))
    .reverse();
}

function titleOf(prompt: string): string {
  const line = storable(prompt).replace(/\s+/g, " ").trim();
  return line.length > TITLE_LENGTH ? `${line.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : line;
}
