import { DEFAULT_PROJECT_ID } from "@agentweave/agent-core";
import type { ProjectRecord } from "@agentweave/agent-core";
import type { Context } from "hono";
import { ApiError, PROJECT_HEADER } from "./http.js";
import type { Caller, Env } from "./http.js";

/** Whether the caller can work in the project. */
export function canUse(caller: Caller, project: ProjectRecord): boolean {
  if (project.archivedAt) return false;
  if (caller.projectId !== null) return caller.projectId === project.id;
  return caller.role === "admin" || caller.organizations[project.organizationId] !== undefined;
}

/**
 * The project that a request is about: the one in its header, else that of the API key, else the
 * default one. Callers do not learn whether a project exists that they cannot use.
 */
export async function findProject(
  c: Context<Env>,
  getProject: (id: string) => Promise<ProjectRecord | null>,
): Promise<ProjectRecord> {
  const caller = c.get("caller");
  const id = c.req.header(PROJECT_HEADER) || caller.projectId || DEFAULT_PROJECT_ID;
  const project = await getProject(id);
  if (project && canUse(caller, project)) return project;
  const message = `There is no project "${id}" that you can use. Name one in the header "X-AgentWeave-Project".`;
  throw new ApiError(404, "project_not_found", message);
}
