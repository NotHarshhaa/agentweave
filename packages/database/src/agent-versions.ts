import type { AgentDefinition } from "@agentweave/agent-core";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Database } from "./client.js";
import { agents, agentVersions } from "./schema.js";
import { storable } from "./storable.js";

/** Returns the agent's latest version, first adding one if the definition has changed. */
export async function saveAgentVersion(tx: Database, projectId: string, agent: AgentDefinition) {
  const definition = storable(agent);
  await tx.insert(agents).values({ projectId, id: agent.id }).onConflictDoNothing();
  // Locks the agent so that concurrent executions cannot claim the same version number.
  await tx.select().from(agents).where(isAgent(projectId, agent.id)).for("update");

  const [latest] = await tx
    .select({
      version: agentVersions,
      unchanged: isDefinition(definition),
    })
    .from(agentVersions)
    .where(isVersionOf(projectId, agent.id))
    .orderBy(desc(agentVersions.version))
    .limit(1);
  if (latest?.unchanged) return latest.version;

  const [created] = await tx
    .insert(agentVersions)
    .values({
      projectId,
      agentId: agent.id,
      version: (latest?.version.version ?? 0) + 1,
      definition,
    })
    .returning();
  return created!;
}

/** Returns one version of the agent. Throws if it is not the given definition. */
export async function findAgentVersion(
  tx: Database,
  projectId: string,
  agent: AgentDefinition,
  version: number,
) {
  const [found] = await tx
    .select({ version: agentVersions, unchanged: isDefinition(storable(agent)) })
    .from(agentVersions)
    .where(and(isVersionOf(projectId, agent.id), eq(agentVersions.version, version)));
  if (!found?.unchanged) {
    throw new Error(`Version ${version} of agent "${agent.id}" is not this definition.`);
  }
  return found.version;
}

const isAgent = (projectId: string, id: string) =>
  and(eq(agents.projectId, projectId), eq(agents.id, id));

export const isVersionOf = (projectId: string, agentId: string) =>
  and(eq(agentVersions.projectId, projectId), eq(agentVersions.agentId, agentId));

/** jsonb equality ignores key order. */
const isDefinition = (definition: AgentDefinition) =>
  sql<boolean>`${agentVersions.definition} = ${JSON.stringify(definition)}::jsonb`;
