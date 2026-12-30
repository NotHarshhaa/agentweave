import type { AgentDefinition } from "@agentweave/agent-core";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Database } from "./client.js";
import { agents, agentVersions } from "./schema.js";
import { storable } from "./storable.js";

/** Returns the agent's latest version, first adding one if the definition has changed. */
export async function saveAgentVersion(tx: Database, agent: AgentDefinition) {
  const definition = storable(agent);
  await tx.insert(agents).values({ id: agent.id }).onConflictDoNothing();
  // Locks the agent so that concurrent executions cannot claim the same version number.
  await tx.select().from(agents).where(eq(agents.id, agent.id)).for("update");

  const [latest] = await tx
    .select({
      version: agentVersions,
      unchanged: isDefinition(definition),
    })
    .from(agentVersions)
    .where(eq(agentVersions.agentId, agent.id))
    .orderBy(desc(agentVersions.version))
    .limit(1);
  if (latest?.unchanged) return latest.version;

  const [created] = await tx
    .insert(agentVersions)
    .values({ agentId: agent.id, version: (latest?.version.version ?? 0) + 1, definition })
    .returning();
  return created!;
}

/** Returns one version of the agent. Throws if it is not the given definition. */
export async function findAgentVersion(tx: Database, agent: AgentDefinition, version: number) {
  const [found] = await tx
    .select({ version: agentVersions, unchanged: isDefinition(storable(agent)) })
    .from(agentVersions)
    .where(and(eq(agentVersions.agentId, agent.id), eq(agentVersions.version, version)));
  if (!found?.unchanged) {
    throw new Error(`Version ${version} of agent "${agent.id}" is not this definition.`);
  }
  return found.version;
}

/** jsonb equality ignores key order. */
const isDefinition = (definition: AgentDefinition) =>
  sql<boolean>`${agentVersions.definition} = ${JSON.stringify(definition)}::jsonb`;
