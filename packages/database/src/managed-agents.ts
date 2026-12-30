import type {
  AgentDefinition,
  AgentVersionRecord,
  ManagedAgentRecord,
} from "@agentweave/agent-core";
import { and, asc, desc, eq } from "drizzle-orm";
import { saveAgentVersion } from "./agent-versions.js";
import type { Database } from "./client.js";
import { agents, agentVersions, managedAgents } from "./schema.js";
import { storable } from "./storable.js";

/** Agents that people edit while the system runs. */
export class ManagedAgentStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Adds an agent that is not published yet. Returns null if the id is taken. */
  async create(definition: AgentDefinition, createdBy: string): Promise<ManagedAgentRecord | null> {
    const { id } = definition;
    return this.#db.transaction(async (tx) => {
      // The id may have versions already, from a deleted agent or one in code. They stay as they are.
      await tx.insert(agents).values({ id }).onConflictDoNothing();
      const created = await tx
        .insert(managedAgents)
        .values({ id, draft: storable(definition), createdBy })
        .onConflictDoNothing()
        .returning({ id: managedAgents.id });
      return created.length > 0 ? find(tx, id) : null;
    });
  }

  async get(id: string): Promise<ManagedAgentRecord | null> {
    return find(this.#db, id);
  }

  /** In the order of their ids. */
  async list(): Promise<ManagedAgentRecord[]> {
    const rows = await select(this.#db).orderBy(asc(managedAgents.id));
    return rows.map(toRecord);
  }

  /** Returns null if there is no such agent. */
  async updateDraft(definition: AgentDefinition): Promise<ManagedAgentRecord | null> {
    const { id } = definition;
    await this.#db
      .update(managedAgents)
      .set({ draft: storable(definition), updatedAt: new Date() })
      .where(eq(managedAgents.id, id));
    return find(this.#db, id);
  }

  /** Makes the draft what everyone runs. Returns null if there is no such agent. */
  async publish(id: string): Promise<ManagedAgentRecord | null> {
    return this.#db.transaction(async (tx) => {
      // Locked, so that the draft cannot change between reading and publishing it.
      const [agent] = await tx
        .select()
        .from(managedAgents)
        .where(eq(managedAgents.id, id))
        .for("update");
      if (!agent) return null;
      const { version } = await saveAgentVersion(tx, agent.draft);
      await tx
        .update(managedAgents)
        .set({ publishedVersion: version })
        .where(eq(managedAgents.id, id));
      return find(tx, id);
    });
  }

  /** The versions that ran or were published, newest first. */
  async listVersions(id: string, limit = 50): Promise<AgentVersionRecord[]> {
    return this.#db
      .select({
        version: agentVersions.version,
        definition: agentVersions.definition,
        createdAt: agentVersions.createdAt,
      })
      .from(agentVersions)
      .where(eq(agentVersions.agentId, id))
      .orderBy(desc(agentVersions.version))
      .limit(limit);
  }

  /** Its runs and versions stay, so the history remains complete. */
  async delete(id: string): Promise<boolean> {
    const deleted = await this.#db
      .delete(managedAgents)
      .where(eq(managedAgents.id, id))
      .returning({ id: managedAgents.id });
    return deleted.length > 0;
  }
}

function select(db: Database) {
  return db
    .select({ agent: managedAgents, published: agentVersions })
    .from(managedAgents)
    .leftJoin(
      agentVersions,
      and(
        eq(agentVersions.agentId, managedAgents.id),
        eq(agentVersions.version, managedAgents.publishedVersion),
      ),
    );
}

async function find(db: Database, id: string): Promise<ManagedAgentRecord | null> {
  const [row] = await select(db).where(eq(managedAgents.id, id));
  return row ? toRecord(row) : null;
}

type Row = Awaited<ReturnType<typeof select>>[number];

function toRecord({ agent, published }: Row): ManagedAgentRecord {
  const { publishedVersion: _publishedVersion, ...rest } = agent;
  return {
    ...rest,
    published: published && { version: published.version, definition: published.definition },
  };
}
