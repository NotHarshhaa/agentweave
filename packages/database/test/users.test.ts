import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema, UserStore } from "../src/index.js";
import type { Session } from "../src/index.js";
import { targets } from "./databases.js";

// Hashing passwords is slow on purpose, and more so on a busy machine.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const password = "correct horse battery";

describe.each(targets)("UserStore on $name", ({ open, skip }) => {
  describe.skipIf(skip)("", () => {
    let database: Awaited<ReturnType<typeof open>>;
    let users: UserStore;

    beforeAll(async () => {
      database = await open();
      await database.migrate();
      users = new UserStore(database.db);
    }, 60_000);
    beforeEach(async () => {
      await database.db.delete(schema.users);
      await database.db.delete(schema.invites);
    });
    afterAll(() => database.close());

    const newUser = () => ({ email: `${randomUUID()}@example.com`, name: "Ann", password });
    const join = async (role: "admin" | "member" = "member", user = newUser()) => {
      const { token } = await users.createInvite(role, "Me");
      return (await users.join(token, user)) as Session;
    };

    it("lets one person join with an invite, even if two try at the same time", async () => {
      const { token, invite } = await users.createInvite("member", "Me");
      expect(await users.listInvites()).toEqual([invite]);
      const tries = await Promise.all([users.join(token, newUser()), users.join(token, newUser())]);
      expect(tries.filter((result) => result === "invalid_invite")).toHaveLength(1);
      expect(await users.list()).toMatchObject([{ role: "member" }]);
      expect(await users.getInvite(token)).toBeNull();
      expect(await users.listInvites()).toEqual([]);
    });

    it("refuses invites that are made up, revoked or old, and addresses that are taken", async () => {
      expect(await users.join("awi_x", newUser())).toBe("invalid_invite");
      const revoked = await users.createInvite("admin", "Me");
      expect(await users.revokeInvite(revoked.invite.id)).toBe(true);
      expect(await users.join(revoked.token, newUser())).toBe("invalid_invite");

      const old = await users.createInvite("admin", "Me");
      await database.db
        .update(schema.invites)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(schema.invites.id, old.invite.id));
      expect(await users.join(old.token, newUser())).toBe("invalid_invite");

      const user = newUser();
      await join("member", user);
      const { token } = await users.createInvite("admin", "Me");
      expect(await users.join(token, user)).toBe("email_taken");
      // It still works for another address.
      expect(await users.join(token, newUser())).toMatchObject({ user: { role: "admin" } });
    });

    it("signs users in and out", async () => {
      const user = newUser();
      const { token } = await join("member", user);
      expect(await users.signIn(user.email, "wrong password!")).toBeNull();
      expect(await users.signIn("nobody@example.com", password)).toBeNull();
      const session = await users.signIn(user.email, password);
      expect(await users.verifySession(session!.token)).toEqual(session!.user);
      expect(JSON.stringify(session!.user)).not.toContain("scrypt");

      await users.signOut(session!.token);
      expect(await users.verifySession(session!.token)).toBeNull();
      expect(await users.verifySession(token)).not.toBeNull();
      await database.db.update(schema.sessions).set({ expiresAt: new Date(Date.now() - 1000) });
      expect(await users.verifySession(token)).toBeNull();
    });

    it("stores no password or token in a readable form", async () => {
      const { token } = await join();
      const { token: invite } = await users.createInvite("member", "Me");
      const stored = JSON.stringify([
        await database.db.select().from(schema.users),
        await database.db.select().from(schema.sessions),
        await database.db.select().from(schema.invites),
      ]);
      for (const secret of [password, token, invite]) expect(stored).not.toContain(secret);
    });

    it("changes passwords, and ends the other sessions", async () => {
      const user = newUser();
      const first = await join("member", user);
      const second = (await users.signIn(user.email, password))!;
      const next = "another long password";
      const { token } = second;
      const { id } = second.user;
      expect(await users.changePassword(id, { current: "wrong", next, token })).toBe(false);
      expect(await users.changePassword(id, { current: password, next, token })).toBe(true);
      expect(await users.verifySession(first.token)).toBeNull();
      expect(await users.verifySession(token)).not.toBeNull();
      expect(await users.signIn(user.email, password)).toBeNull();

      const reset = await users.createPasswordReset(id, "Me");
      // The link cannot be used to add somebody.
      expect(await users.join(reset!.token, newUser())).toBe("invalid_invite");
      const session = (await users.resetPassword(reset!.token, password)) as Session;
      expect(await users.verifySession(token)).toBeNull();
      expect(await users.verifySession(session.token)).toMatchObject({ id });
      expect(await users.resetPassword(reset!.token, next)).toBe("invalid_invite");
    });

    it("ends all links for a new password once the password has changed", async () => {
      const user = newUser();
      const {
        token,
        user: { id },
      } = await join("member", user);
      const link = async () => (await users.createPasswordReset(id, "Me"))!.token;
      const [older, newer] = [await link(), await link()];
      const session = (await users.resetPassword(newer, password)) as Session;
      expect(session.token).not.toBe(token);
      expect(await users.resetPassword(older, "another long password")).toBe("invalid_invite");

      const unused = await link();
      const change = { current: password, next: "another long password", token: session.token };
      expect(await users.changePassword(id, change)).toBe(true);
      expect(await users.getInvite(unused)).toBeNull();
    });

    it("shuts out disabled users at once", async () => {
      await join("admin");
      const user = newUser();
      const { token, user: record } = await join("member", user);
      const reset = await users.createPasswordReset(record.id, "Me");
      expect(await users.update(record.id, { disabled: true })).toMatchObject({ id: record.id });
      expect(await users.verifySession(token)).toBeNull();
      expect(await users.signIn(user.email, password)).toBeNull();
      expect(await users.resetPassword(reset!.token, password)).toBe("invalid_invite");
      expect(await users.createPasswordReset(record.id, "Me")).toBeNull();
      await users.update(record.id, { disabled: false });
      expect(await users.verifySession(token)).toBeNull();
      expect(await users.signIn(user.email, password)).not.toBeNull();
    });

    it("always keeps an admin", async () => {
      const [a, b] = [(await join("admin")).user.id, (await join("admin")).user.id];
      const results = await Promise.all([
        users.update(a, { role: "member" }),
        users.update(b, { disabled: true }),
      ]);
      expect(results.filter((result) => result === "last_admin")).toHaveLength(1);
      expect(await users.update(randomUUID(), { role: "member" })).toBeNull();
      expect(await users.update("no-uuid", { role: "admin" })).toBeNull();
    });
  });
});
