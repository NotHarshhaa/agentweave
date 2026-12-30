import {
  DEFAULT_PROJECT_ID,
  emailSchema,
  organizationChangeSchema,
  organizationInputSchema,
  projectChangeSchema,
  projectInputSchema,
  userRoles,
} from "@agentweave/agent-core";
import type { OrganizationStore } from "@agentweave/database";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import {
  ApiError,
  audit,
  organizationNotFound,
  readBody,
  requireAdmin,
  requireOrganizationAdmin,
} from "./http.js";
import type { Caller, Env } from "./http.js";
import { canUse } from "./project-access.js";

const roleSchema = z.enum(userRoles);
const memberSchema = z.strictObject({ email: emailSchema, role: roleSchema.default("member") });
const memberRoleSchema = z.strictObject({ role: roleSchema });

const memberNotFound = () =>
  new ApiError(404, "member_not_found", "This person is not in the organization.");

/** The organizations that a caller can use, with the projects in them. */
export async function listAccessible(organizations: OrganizationStore, caller: Caller) {
  const [all, projects] = await Promise.all([organizations.list(), organizations.listProjects()]);
  const usable = projects.filter((project) => canUse(caller, project));
  return all
    .map(({ id, name }) => ({
      id,
      name,
      /** What the caller may do there. */
      role: caller.role === "admin" ? ("admin" as const) : (caller.organizations[id] ?? "member"),
      projects: usable
        .filter(({ organizationId }) => organizationId === id)
        .map((project) => ({ id: project.id, name: project.name })),
    }))
    .filter(
      ({ id, projects: own }) =>
        caller.role === "admin" || caller.organizations[id] !== undefined || own.length > 0,
    );
}

/** Manages organizations with their projects and members. */
export function organizationRoutes(organizations: OrganizationStore): Hono<Env> {
  const app = new Hono<Env>();

  app.get("/", async (c) =>
    c.json({ organizations: await listAccessible(organizations, c.get("caller")) }),
  );

  app.post("/", async (c) => {
    requireAdmin(c);
    const input = await readBody(c, organizationInputSchema);
    const created = await organizations.create(input);
    if (!created) throw taken("an organization", input.id);
    audit(c, "organization.created", created.id, {}, { organizationId: created.id });
    return c.json(created, 201);
  });

  /** With archived projects, which only its admins can see. */
  app.get("/:id", async (c) => {
    const id = managed(c);
    const [organization, projects, members] = await Promise.all([
      organizations.get(id),
      organizations.listProjects(),
      organizations.listMembers(id),
    ]);
    if (!organization) throw organizationNotFound();
    return c.json({
      ...organization,
      projects: projects.filter(({ organizationId }) => organizationId === id),
      members,
    });
  });

  app.put("/:id", async (c) => {
    const id = managed(c);
    const { name } = await readBody(c, organizationChangeSchema);
    const updated = await organizations.rename(id, name);
    if (!updated) throw organizationNotFound();
    audit(c, "organization.updated", id, { name }, { organizationId: id });
    return c.json(updated);
  });

  app.post("/:id/projects", async (c) => {
    const organizationId = managed(c);
    const input = await readBody(c, projectInputSchema);
    if (!(await organizations.get(organizationId))) throw organizationNotFound();
    const created = await organizations.createProject(organizationId, input);
    if (!created) throw taken("a project", input.id);
    audit(c, "project.created", created.id, {}, { organizationId, projectId: created.id });
    return c.json(created, 201);
  });

  app.put("/:id/projects/:projectId", async (c) => {
    const organizationId = managed(c);
    const projectId = c.req.param("projectId");
    const change = await readBody(c, projectChangeSchema);
    const project = await organizations.getProject(projectId);
    if (project?.organizationId !== organizationId) {
      throw new ApiError(404, "project_not_found", "There is no such project.");
    }
    if (change.archived && projectId === DEFAULT_PROJECT_ID) {
      throw new ApiError(409, "default_project", "The default project cannot be archived.");
    }
    const updated = await organizations.updateProject(projectId, change);
    const details = JSON.parse(JSON.stringify(change)) as Record<string, string | boolean>;
    audit(c, "project.updated", projectId, details, { organizationId, projectId });
    return c.json(updated);
  });

  /** Adds somebody who has an account, or changes their role. */
  app.post("/:id/members", async (c) => {
    const organizationId = managed(c);
    const { email, role } = await readBody(c, memberSchema);
    if (!(await organizations.get(organizationId))) throw organizationNotFound();
    const userId = await organizations.setMemberByEmail(organizationId, email, role);
    if (!userId) {
      const message = "Nobody has an account with this email address. Send them an invite link.";
      throw new ApiError(404, "user_not_found", message);
    }
    audit(c, "member.added", userId, { role }, { organizationId });
    return c.json({ userId, role }, 201);
  });

  app.put("/:id/members/:userId", async (c) => {
    const organizationId = managed(c);
    const userId = c.req.param("userId");
    const { role } = await readBody(c, memberRoleSchema);
    if (!(await organizations.setRole(organizationId, userId, role))) throw memberNotFound();
    audit(c, "member.updated", userId, { role }, { organizationId });
    return c.json({ userId, role });
  });

  app.delete("/:id/members/:userId", async (c) => {
    const organizationId = managed(c);
    const userId = c.req.param("userId");
    if (!(await organizations.removeMember(organizationId, userId))) throw memberNotFound();
    audit(c, "member.removed", userId, {}, { organizationId });
    return c.body(null, 204);
  });

  return app;
}

/** The organization in the address, if the caller may manage it. */
function managed(c: Context<Env>): string {
  const id = c.req.param("id") ?? "";
  requireOrganizationAdmin(c, id);
  return id;
}

const taken = (what: string, id: string) =>
  new ApiError(409, "id_taken", `There is already ${what} "${id}".`);
