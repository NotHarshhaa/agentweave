import { randomUUID } from "node:crypto";
import { DEFAULT_ORGANIZATION_ID } from "@agentweave/agent-core";
import type { InviteRecord, UserRecord, UserRole } from "@agentweave/agent-core";
import { and, asc, eq, gt, isNull, lt, ne } from "drizzle-orm";
import type { Database } from "./client.js";
import { hashPassword, verifyPassword } from "./passwords.js";
import { invites, organizationMembers, sessions, users } from "./schema.js";
import { createToken, hashToken } from "./tokens.js";
import { isUuid } from "./uuid.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 30;
const INVITE_DAYS = 7;
/** Starts the tokens of sessions, and sets them apart from API keys. */
export const SESSION_PREFIX = "aws";

const userColumns = {
  id: users.id,
  email: users.email,
  name: users.name,
  role: users.role,
  createdAt: users.createdAt,
  disabledAt: users.disabledAt,
};
const inviteColumns = {
  id: invites.id,
  role: invites.role,
  userId: invites.userId,
  organizationId: invites.organizationId,
  organizationRole: invites.organizationRole,
  createdBy: invites.createdBy,
  createdAt: invites.createdAt,
  expiresAt: invites.expiresAt,
};

export interface Session {
  /** Not available again, because only its hash is stored. */
  token: string;
  expiresAt: Date;
  user: UserRecord;
}

export type NewUser = Pick<UserRecord, "email" | "name"> & { password: string };

/** People who can sign in, their sessions, and the links with which they join. */
export class UserStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /**
   * A link with which somebody can join, by default as a member of the default organization. The
   * returned `token` is not available again.
   */
  async createInvite(
    role: UserRole,
    createdBy: string,
    organizationId: string = DEFAULT_ORGANIZATION_ID,
    organizationRole: UserRole = role,
  ): Promise<{ invite: InviteRecord; token: string }> {
    return this.#insertInvite({ role, createdBy, userId: null, organizationId, organizationRole });
  }

  /** A link with which an existing user can set a new password. Null if there is no such user. */
  async createPasswordReset(
    userId: string,
    createdBy: string,
  ): Promise<{ invite: InviteRecord; token: string } | null> {
    const user = await this.get(userId);
    if (!user || user.disabledAt) return null;
    const { role } = user;
    return this.#insertInvite({
      role,
      createdBy,
      userId,
      organizationId: null,
      organizationRole: null,
    });
  }

  async #insertInvite(values: Omit<InviteRecord, "createdAt" | "expiresAt" | "id">) {
    const token = createToken("awi");
    const [invite] = await this.#db
      .insert(invites)
      .values({
        id: randomUUID(),
        ...values,
        tokenHash: hashToken(token),
        expiresAt: daysFromNow(INVITE_DAYS),
      })
      .returning(inviteColumns);
    return { invite: invite!, token };
  }

  /** The invite, or null if it was used or revoked, or is too old. */
  async getInvite(token: string): Promise<InviteRecord | null> {
    const [invite] = await this.#db
      .select(inviteColumns)
      .from(invites)
      .where(and(eq(invites.tokenHash, hashToken(token)), isOpen()));
    return invite ?? null;
  }

  /** Those that can still be used, oldest first. */
  async listInvites(): Promise<InviteRecord[]> {
    return this.#db
      .select(inviteColumns)
      .from(invites)
      .where(isOpen())
      .orderBy(asc(invites.createdAt));
  }

  async revokeInvite(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const revoked = await this.#db
      .delete(invites)
      .where(and(eq(invites.id, id), isOpen()))
      .returning({ id: invites.id });
    return revoked.length > 0;
  }

  /** Creates the user that an invite is for, and signs them in. */
  async join(token: string, user: NewUser): Promise<Session | "email_taken" | "invalid_invite"> {
    // Without a valid invite, nobody can make the server do the work of hashing.
    const open = await this.getInvite(token);
    if (!open || open.userId) return "invalid_invite";
    const { email, name, password } = user;
    const passwordHash = await hashPassword(password);
    return this.#db.transaction(async (tx) => {
      const [taken] = await tx.select().from(users).where(eq(users.email, email));
      if (taken) return "email_taken";
      const invite = await useInvite(tx, token);
      if (!invite) return "invalid_invite";
      const [created] = await tx
        .insert(users)
        .values({ id: randomUUID(), email, name, role: invite.role, passwordHash })
        .returning(userColumns);
      const { organizationId, organizationRole } = invite;
      if (organizationId && organizationRole) {
        await tx
          .insert(organizationMembers)
          .values({ organizationId, userId: created!.id, role: organizationRole });
      }
      return startSession(tx, created!);
    });
  }

  /** Sets the password of the user that a link is for, and signs them out everywhere else. */
  async resetPassword(token: string, password: string): Promise<Session | "invalid_invite"> {
    const open = await this.getInvite(token);
    if (!open?.userId) return "invalid_invite";
    const passwordHash = await hashPassword(password);
    return this.#db.transaction(async (tx) => {
      const invite = await useInvite(tx, token);
      if (!invite?.userId) return "invalid_invite";
      const [user] = await tx
        .update(users)
        .set({ passwordHash })
        .where(and(eq(users.id, invite.userId), isNull(users.disabledAt)))
        .returning(userColumns);
      if (!user) return "invalid_invite";
      await tx.delete(sessions).where(eq(sessions.userId, user.id));
      await revokeResets(tx, user.id);
      return startSession(tx, user);
    });
  }

  /** Returns null if the email address or the password is wrong, without saying which. */
  async signIn(email: string, password: string): Promise<Session | null> {
    const [found] = await this.#db
      .select({ user: userColumns, passwordHash: users.passwordHash })
      .from(users)
      .where(and(eq(users.email, email), isNull(users.disabledAt)));
    // Takes as long when there is no such user, so that the time does not tell.
    const matches = await verifyPassword(password, found?.passwordHash ?? (await unusedHash()));
    if (!found || !matches) return null;
    // Old sessions are of no use to anyone.
    await this.#db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
    return startSession(this.#db, found.user);
  }

  /** The user who is signed in with this token, or null. */
  async verifySession(token: string): Promise<UserRecord | null> {
    const [user] = await this.#db
      .select(userColumns)
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(
        and(
          eq(sessions.tokenHash, hashToken(token)),
          gt(sessions.expiresAt, new Date()),
          isNull(users.disabledAt),
        ),
      );
    return user ?? null;
  }

  async signOut(token: string): Promise<void> {
    await this.#db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  }

  /** Returns false if the current password is wrong. Signs the user out everywhere else. */
  async changePassword(
    userId: string,
    { current, next, token }: { current: string; next: string; token: string },
  ): Promise<boolean> {
    const [user] = await this.#db.select().from(users).where(eq(users.id, userId));
    if (!user || !(await verifyPassword(current, user.passwordHash))) return false;
    const passwordHash = await hashPassword(next);
    await this.#db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
      await tx
        .delete(sessions)
        .where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, hashToken(token))));
      await revokeResets(tx, userId);
    });
    return true;
  }

  async get(id: string): Promise<UserRecord | null> {
    if (!isUuid(id)) return null;
    const [user] = await this.#db.select(userColumns).from(users).where(eq(users.id, id));
    return user ?? null;
  }

  /** Oldest first. */
  async list(): Promise<UserRecord[]> {
    return this.#db.select(userColumns).from(users).orderBy(asc(users.createdAt));
  }

  /** Changes what a user may do. Refuses to leave the system without an admin. */
  async update(
    id: string,
    { role, disabled }: { role?: UserRole | undefined; disabled?: boolean | undefined },
  ): Promise<UserRecord | "last_admin" | null> {
    if (!isUuid(id)) return null;
    return this.#db.transaction(async (tx) => {
      // Locked, so that two admins cannot remove each other at the same time.
      const admins = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, "admin"), isNull(users.disabledAt)))
        .orderBy(asc(users.id))
        .for("update");
      const stops = role === "member" || disabled === true;
      if (stops && admins.length === 1 && admins[0]?.id === id) return "last_admin";

      const [updated] = await tx
        .update(users)
        .set({
          ...(role !== undefined && { role }),
          ...(disabled !== undefined && { disabledAt: disabled ? new Date() : null }),
        })
        .where(eq(users.id, id))
        .returning(userColumns);
      if (!updated) return null;
      if (disabled) {
        await tx.delete(sessions).where(eq(sessions.userId, id));
        await tx.delete(invites).where(eq(invites.userId, id));
      }
      return updated;
    });
  }
}

/** Older links must not undo a password that the user has just chosen. */
async function revokeResets(tx: Database, userId: string): Promise<void> {
  await tx.delete(invites).where(and(eq(invites.userId, userId), isOpen()));
}

const daysFromNow = (days: number) => new Date(Date.now() + days * DAY_MS);

const isOpen = () => and(isNull(invites.usedAt), gt(invites.expiresAt, new Date()));

/** Takes the invite, so that nobody else can use it. Null if somebody already did. */
async function useInvite(tx: Database, token: string): Promise<InviteRecord | null> {
  const [invite] = await tx
    .update(invites)
    .set({ usedAt: new Date() })
    .where(and(eq(invites.tokenHash, hashToken(token)), isOpen()))
    .returning(inviteColumns);
  return invite ?? null;
}

async function startSession(db: Database, user: UserRecord): Promise<Session> {
  const token = createToken(SESSION_PREFIX);
  const expiresAt = daysFromNow(SESSION_DAYS);
  await db.insert(sessions).values({ tokenHash: hashToken(token), userId: user.id, expiresAt });
  return { token, expiresAt, user };
}

let unused: Promise<string> | undefined;
const unusedHash = () => (unused ??= hashPassword(createToken("unused")));
