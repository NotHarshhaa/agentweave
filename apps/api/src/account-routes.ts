import {
  DEFAULT_ORGANIZATION_ID,
  DEFAULT_PROJECT_ID,
  emailSchema,
  passwordSchema,
  userNameSchema,
  userRoles,
} from "@agentweave/agent-core";
import type { AuditActor } from "@agentweave/agent-core";
import type { ApiKeyStore, OrganizationStore, Session, UserStore } from "@agentweave/database";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import {
  ApiError,
  audit,
  bearerToken,
  organizationNotFound,
  readBody,
  readQuery,
  requireAdmin,
  requireOrganizationAdmin,
} from "./http.js";
import type { Env } from "./http.js";
import { listAccessible } from "./organization-routes.js";
import { SignInLimiter } from "./sign-in-limiter.js";

export interface AccountOptions {
  users: UserStore;
  keys: Pick<ApiKeyStore, "create" | "get" | "list" | "revoke">;
  organizations: OrganizationStore;
}

const secret = z.string().min(1).max(200);
const signInSchema = z.strictObject({ email: emailSchema, password: secret });
const inviteTokenSchema = z.strictObject({ token: secret });
const joinSchema = z.strictObject({
  token: secret,
  email: emailSchema,
  name: userNameSchema,
  password: passwordSchema,
});
const resetSchema = z.strictObject({ token: secret, password: passwordSchema });
const changePasswordSchema = z.strictObject({ current: secret, next: passwordSchema });
const roleSchema = z.enum(userRoles);
const inviteSchema = z.strictObject({
  role: roleSchema.default("member"),
  /** The organization that the new user joins. */
  organizationId: z.string().default(DEFAULT_ORGANIZATION_ID),
  /** Defaults to the role above. */
  organizationRole: roleSchema.optional(),
});
const inviteListSchema = z.strictObject({ organizationId: z.string().optional() });
const updateSchema = z.strictObject({
  role: roleSchema.optional(),
  disabled: z.boolean().optional(),
});
const keySchema = z.strictObject({
  name: userNameSchema,
  role: roleSchema.default("member"),
  /** The project that a member's key can use. Admins' keys can use all. */
  projectId: z.string().default(DEFAULT_PROJECT_ID),
});

const tooMany = () =>
  new ApiError(429, "too_many_attempts", "Too many attempts. Try again in a few minutes.");
const invalidInvite = () =>
  new ApiError(
    410,
    "invalid_invite",
    "This link was already used, or is too old. Ask for another.",
  );
const userNotFound = () => new ApiError(404, "user_not_found", "There is no such active user.");

/** For people who are not signed in yet. These are the only routes that need no key. */
export function signInRoutes({ users }: AccountOptions): Hono<Env> {
  const app = new Hono<Env>();
  const limiter = new SignInLimiter();

  app.post("/sign-in", async (c) => {
    const { email, password } = await readBody(c, signInSchema);
    const session = await limiter.run(email, () => users.signIn(email, password));
    if (session === "limited") throw tooMany();
    if (!session) {
      throw new ApiError(401, "wrong_credentials", "The email address or the password is wrong.");
    }
    noteSignIn(c, "user.signed_in", session);
    return c.json(session);
  });

  app.post("/invite", async (c) => {
    const { token } = await readBody(c, inviteTokenSchema);
    const invite = await users.getInvite(token);
    if (!invite) throw invalidInvite();
    return c.json({ kind: invite.userId ? "reset" : "join", role: invite.role });
  });

  app.post("/join", async (c) => {
    const { token, ...user } = await readBody(c, joinSchema);
    return answer(c, "user.joined", await users.join(token, user));
  });

  app.post("/reset", async (c) => {
    const { token, password } = await readBody(c, resetSchema);
    return answer(c, "user.password_reset", await users.resetPassword(token, password));
  });

  function answer(
    c: Context<Env>,
    action: string,
    result: Session | "email_taken" | "invalid_invite",
  ) {
    if (result === "invalid_invite") throw invalidInvite();
    if (result === "email_taken") {
      throw new ApiError(409, "email_taken", "There is already a user with this email address.");
    }
    noteSignIn(c, action, result);
    return c.json(result, 201);
  }

  return app;
}

function noteSignIn(c: Context<Env>, action: string, { user: { id, name } }: Session): void {
  const actor: AuditActor = { type: "user", id, name };
  audit(c, action, id, {}, { actor });
}

/** What people can do with their own account. */
export function ownAccountRoutes({ users, organizations }: AccountOptions): Hono<Env> {
  const app = new Hono<Env>();
  const limiter = new SignInLimiter();

  /** With the organizations and projects that the caller can use. */
  app.get("/", async (c) => {
    const { name, role, userId } = c.get("caller");
    const accessible = await listAccessible(organizations, c.get("caller"));
    return c.json({ name, role, userId, organizations: accessible });
  });

  app.post("/sign-out", async (c) => {
    if (c.get("caller").userId) await users.signOut(bearerToken(c)!);
    return c.body(null, 204);
  });

  app.post("/password", async (c) => {
    const { userId } = c.get("caller");
    if (!userId) throw new ApiError(409, "no_password", "An API key has no password.");
    const change = { ...(await readBody(c, changePasswordSchema)), token: bearerToken(c)! };
    const changed = await limiter.run(userId, async () =>
      (await users.changePassword(userId, change)) ? true : null,
    );
    if (changed === "limited") throw tooMany();
    if (!changed) throw new ApiError(403, "wrong_password", "The current password is wrong.");
    audit(c, "user.password_changed", userId);
    return c.body(null, 204);
  });

  return app;
}

/**
 * Manages who can use the system. Users are only for admins. The admins of an organization can
 * also invite people to it, and create keys for its projects.
 */
export function teamRoutes({ users, keys, organizations }: AccountOptions): Hono<Env> {
  const app = new Hono<Env>();
  app.use("/users/*", async (c: Context<Env>, next) => {
    requireAdmin(c);
    return next();
  });
  const keyNotFound = () => new ApiError(404, "api_key_not_found", "There is no such active key.");

  app.get("/users", async (c) => c.json({ users: await users.list() }));

  app.put("/users/:id", async (c) => {
    const updated = await users.update(c.req.param("id"), await readBody(c, updateSchema));
    if (!updated) throw userNotFound();
    if (updated === "last_admin") {
      throw new ApiError(
        409,
        "last_admin",
        "This is the only admin. Make somebody else one first.",
      );
    }
    const { role, disabledAt } = updated;
    audit(c, "user.updated", updated.id, { role, disabled: disabledAt !== null });
    return c.json(updated);
  });

  app.post("/users/:id/password-reset", async (c) => {
    const reset = await users.createPasswordReset(c.req.param("id"), c.get("caller").name);
    if (!reset) throw userNotFound();
    audit(c, "user.reset_link_created", c.req.param("id"));
    return c.json(reset, 201);
  });

  /** All of them, or only those to an organization, which its admins can see too. */
  app.get("/invites", async (c) => {
    const { organizationId } = readQuery(c, inviteListSchema);
    if (organizationId === undefined) requireAdmin(c);
    else requireOrganizationAdmin(c, organizationId);
    const invites = await users.listInvites();
    return c.json({
      invites: invites.filter(
        (invite) => organizationId === undefined || invite.organizationId === organizationId,
      ),
    });
  });

  app.post("/invites", async (c) => {
    const { role, organizationId, organizationRole = role } = await readBody(c, inviteSchema);
    requireOrganizationAdmin(c, organizationId);
    if (role === "admin") requireAdmin(c);
    if (!(await organizations.get(organizationId))) throw organizationNotFound();
    const createdBy = c.get("caller").name;
    const created = await users.createInvite(role, createdBy, organizationId, organizationRole);
    audit(c, "invite.created", created.invite.id, { role, organizationRole }, { organizationId });
    return c.json(created, 201);
  });

  app.delete("/invites/:id", async (c) => {
    const id = c.req.param("id");
    const invite = (await users.listInvites()).find((other) => other.id === id);
    if (invite?.organizationId) requireOrganizationAdmin(c, invite.organizationId);
    else requireAdmin(c);
    if (!(await users.revokeInvite(id))) throw invalidInvite();
    audit(c, "invite.revoked", id, {}, { organizationId: invite?.organizationId ?? null });
    return c.body(null, 204);
  });

  /** Those of the projects that the caller manages. */
  app.get("/api-keys", async (c) => {
    const caller = c.get("caller");
    const managed = Object.values(caller.organizations).includes("admin");
    if (!managed) requireAdmin(c);
    const projects = new Map(
      (await organizations.listProjects()).map((project) => [project.id, project.organizationId]),
    );
    const visible = (await keys.list()).filter(
      ({ projectId }) =>
        caller.role === "admin" ||
        (projectId !== null && caller.organizations[projects.get(projectId)!] === "admin"),
    );
    return c.json({ keys: visible });
  });

  app.post("/api-keys", async (c) => {
    const { name, role, projectId } = await readBody(c, keySchema);
    const scope = await scopeOf(c, role === "admin" ? null : projectId);
    const created = await keys.create(name, role, projectId);
    audit(c, "api_key.created", created.id, { name, role }, scope);
    return c.json(created, 201);
  });

  app.delete("/api-keys/:id", async (c) => {
    const key = await keys.get(c.req.param("id"));
    if (!key) {
      requireAdmin(c);
      throw keyNotFound();
    }
    const scope = await scopeOf(c, key.projectId);
    if (!(await keys.revoke(key.id))) throw keyNotFound();
    audit(c, "api_key.revoked", key.id, { name: key.name }, scope);
    return c.body(null, 204);
  });

  /** Refuses callers who may not manage keys of the project, or those of admins if it is null. */
  async function scopeOf(c: Context<Env>, projectId: string | null) {
    if (projectId === null) {
      requireAdmin(c);
      return { organizationId: null, projectId };
    }
    const project = await organizations.getProject(projectId);
    const { role, organizations: memberships } = c.get("caller");
    if (!project || (role !== "admin" && !memberships[project.organizationId])) {
      requireAdmin(c);
      throw new ApiError(404, "project_not_found", `There is no project "${projectId}".`);
    }
    requireOrganizationAdmin(c, project.organizationId);
    return { organizationId: project.organizationId, projectId };
  }

  return app;
}
