import type {
  AgentDefinition,
  AgentVersionRecord,
  ManagedAgentRecord,
} from "@agentweave/agent-core";
import { and, asc, desc, eq } from "drizzle-orm";
import { isVersionOf, saveAgentVersion } from "./agent-versions.js";
import type { Database } from "./client.js";
import { agents, agentVersions, managedAgents } from "./schema.js";
import { storable } from "./storable.js";

/** Agents of one project that people edit while the system runs. */
export class ManagedAgentStore {
  readonly #db: Database;
  readonly #projectId: string;

  constructor(db: Database, projectId: string) {
    this.#db = db;
    this.#projectId = projectId;
  }

  /** Adds an agent that is not published yet. Returns null if the id is taken. */
  async create(definition: AgentDefinition, createdBy: string): Promise<ManagedAgentRecord | null> {
    const { id } = definition;
    const projectId = this.#projectId;
    return this.#db.transaction(async (tx) => {
      // The id may have versions already, from a deleted agent or one in code. They stay as they are.
      await tx.insert(agents).values({ projectId, id }).onConflictDoNothing();
      const created = await tx
        .insert(managedAgents)
        .values({ projectId, id, draft: storable(definition), createdBy })
        .onConflictDoNothing()
        .returning({ id: managedAgents.id });
      return created.length > 0 ? this.#find(tx, id) : null;
    });
  }

  async get(id: string): Promise<ManagedAgentRecord | null> {
    return this.#find(this.#db, id);
  }

  /** In the order of their ids. */
  async list(): Promise<ManagedAgentRecord[]> {
    const rows = await select(this.#db)
      .where(eq(managedAgents.projectId, this.#projectId))
      .orderBy(asc(managedAgents.id));
    return rows.map(toRecord);
  }

  /** Returns null if there is no such agent. */
  async updateDraft(definition: AgentDefinition): Promise<ManagedAgentRecord | null> {
    const { id } = definition;
    await this.#db
      .update(managedAgents)
      .set({ draft: storable(definition), updatedAt: new Date() })
      .where(this.#is(id));
    return this.#find(this.#db, id);
  }

  /** Makes the draft what everyone runs. Returns null if there is no such agent. */
  async publish(id: string): Promise<ManagedAgentRecord | null> {
    return this.#db.transaction(async (tx) => {
      // Locked, so that the draft cannot change between reading and publishing it.
      const [agent] = await tx.select().from(managedAgents).where(this.#is(id)).for("update");
      if (!agent) return null;
      const { version } = await saveAgentVersion(tx, this.#projectId, agent.draft);
      await tx.update(managedAgents).set({ publishedVersion: version }).where(this.#is(id));
      return this.#find(tx, id);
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
      .where(isVersionOf(this.#projectId, id))
      .orderBy(desc(agentVersions.version))
      .limit(limit);
  }

  /** Its runs and versions stay, so the history remains complete. */
  async delete(id: string): Promise<boolean> {
    const deleted = await this.#db
      .delete(managedAgents)
      .where(this.#is(id))
      .returning({ id: managedAgents.id });
    return deleted.length > 0;
  }

  #is(id: string) {
    return and(eq(managedAgents.projectId, this.#projectId), eq(managedAgents.id, id));
  }

  async #find(db: Database, id: string): Promise<ManagedAgentRecord | null> {
    const [row] = await select(db).where(this.#is(id));
    return row ? toRecord(row) : null;
  }
}

function select(db: Database) {
  return db
    .select({ agent: managedAgents, published: agentVersions })
    .from(managedAgents)
    .leftJoin(
      agentVersions,
      and(
        eq(agentVersions.projectId, managedAgents.projectId),
        eq(agentVersions.agentId, managedAgents.id),
        eq(agentVersions.version, managedAgents.publishedVersion),
      ),
    );
}

type Row = Awaited<ReturnType<typeof select>>[number];

function toRecord({ agent, published }: Row): ManagedAgentRecord {
  const { projectId: _projectId, publishedVersion: _publishedVersion, ...rest } = agent;
  return {
    ...rest,
    published: published && { version: published.version, definition: published.definition },
  };
}
