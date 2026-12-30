import { emailSchema, passwordSchema, userNameSchema, userRoles } from "@agentweave/agent-core";
import type { ApiKeyStore, Session, UserStore } from "@agentweave/database";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import { ApiError, bearerToken, readBody, requireAdmin } from "./http.js";
import type { Env } from "./http.js";
import { SignInLimiter } from "./sign-in-limiter.js";

export interface AccountOptions {
  users: UserStore;
  keys: Pick<ApiKeyStore, "create" | "list" | "revoke">;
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
const inviteSchema = z.strictObject({ role: roleSchema.default("member") });
const updateSchema = z.strictObject({
  role: roleSchema.optional(),
  disabled: z.boolean().optional(),
});
const keySchema = z.strictObject({ name: userNameSchema, role: roleSchema.default("member") });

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
export function signInRoutes({ users }: AccountOptions): Hono {
  const app = new Hono();
  const limiter = new SignInLimiter();

  app.post("/sign-in", async (c) => {
    const { email, password } = await readBody(c, signInSchema);
    const session = await limiter.run(email, () => users.signIn(email, password));
    if (session === "limited") throw tooMany();
    if (!session) {
      throw new ApiError(401, "wrong_credentials", "The email address or the password is wrong.");
    }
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
    return answer(c, await users.join(token, user));
  });

  app.post("/reset", async (c) => {
    const { token, password } = await readBody(c, resetSchema);
    return answer(c, await users.resetPassword(token, password));
  });

  function answer(c: Context, result: Session | "email_taken" | "invalid_invite") {
    if (result === "invalid_invite") throw invalidInvite();
    if (result === "email_taken") {
      throw new ApiError(409, "email_taken", "There is already a user with this email address.");
    }
    return c.json(result, 201);
  }

  return app;
}

/** What people can do with their own account. */
export function ownAccountRoutes({ users }: AccountOptions): Hono<Env> {
  const app = new Hono<Env>();
  const limiter = new SignInLimiter();

  app.get("/", (c) => c.json(c.get("caller")));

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
    return c.body(null, 204);
  });

  return app;
}

/** Manages who can use the system. Only for admins. */
export function teamRoutes({ users, keys }: AccountOptions): Hono<Env> {
  const app = new Hono<Env>();
  for (const path of ["/users/*", "/invites/*", "/api-keys/*"]) {
    app.use(path, async (c: Context<Env>, next) => {
      requireAdmin(c);
      return next();
    });
  }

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
    return c.json(updated);
  });

  app.post("/users/:id/password-reset", async (c) => {
    const reset = await users.createPasswordReset(c.req.param("id"), c.get("caller").name);
    if (!reset) throw userNotFound();
    return c.json(reset, 201);
  });

  app.get("/invites", async (c) => c.json({ invites: await users.listInvites() }));

  app.post("/invites", async (c) => {
    const { role } = await readBody(c, inviteSchema);
    return c.json(await users.createInvite(role, c.get("caller").name), 201);
  });

  app.delete("/invites/:id", async (c) => {
    if (!(await users.revokeInvite(c.req.param("id")))) throw invalidInvite();
    return c.body(null, 204);
  });

  app.get("/api-keys", async (c) => c.json({ keys: await keys.list() }));

  app.post("/api-keys", async (c) => {
    const { name, role } = await readBody(c, keySchema);
    return c.json(await keys.create(name, role), 201);
  });

  app.delete("/api-keys/:id", async (c) => {
    if (!(await keys.revoke(c.req.param("id")))) {
      throw new ApiError(404, "api_key_not_found", "There is no such active key.");
    }
    return c.body(null, 204);
  });

  return app;
}
