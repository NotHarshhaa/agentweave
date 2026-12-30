import type {
  OrganizationInput,
  OrganizationMember,
  OrganizationRecord,
  ProjectChange,
  ProjectInput,
  ProjectRecord,
  UserRole,
} from "@agentweave/agent-core";
import { and, asc, eq } from "drizzle-orm";
import type { Database } from "./client.js";
import { organizationMembers, organizations, projects, users } from "./schema.js";
import { isUuid } from "./uuid.js";

/** Organizations, their projects, and who belongs to them. */
export class OrganizationStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Returns null if the id is taken. */
  async create(organization: OrganizationInput): Promise<OrganizationRecord | null> {
    const [created] = await this.#db
      .insert(organizations)
      .values(organization)
      .onConflictDoNothing()
      .returning();
    return created ?? null;
  }

  async get(id: string): Promise<OrganizationRecord | null> {
    const [found] = await this.#db.select().from(organizations).where(eq(organizations.id, id));
    return found ?? null;
  }

  async list(): Promise<OrganizationRecord[]> {
    return this.#db.select().from(organizations).orderBy(asc(organizations.name));
  }

  async rename(id: string, name: string): Promise<OrganizationRecord | null> {
    const [updated] = await this.#db
      .update(organizations)
      .set({ name })
      .where(eq(organizations.id, id))
      .returning();
    return updated ?? null;
  }

  /** Returns null if the id is taken. */
  async createProject(
    organizationId: string,
    project: ProjectInput,
  ): Promise<ProjectRecord | null> {
    const [created] = await this.#db
      .insert(projects)
      .values({ ...project, organizationId })
      .onConflictDoNothing()
      .returning();
    return created ?? null;
  }

  async getProject(id: string): Promise<ProjectRecord | null> {
    const [found] = await this.#db.select().from(projects).where(eq(projects.id, id));
    return found ?? null;
  }

  /** Those of all organizations, including archived ones. */
  async listProjects(): Promise<ProjectRecord[]> {
    return this.#db.select().from(projects).orderBy(asc(projects.name));
  }

  async updateProject(
    id: string,
    { name, archived }: ProjectChange,
  ): Promise<ProjectRecord | null> {
    if (name === undefined && archived === undefined) return this.getProject(id);
    const [updated] = await this.#db
      .update(projects)
      .set({
        ...(name !== undefined && { name }),
        ...(archived !== undefined && { archivedAt: archived ? new Date() : null }),
      })
      .where(eq(projects.id, id))
      .returning();
    return updated ?? null;
  }

  /** The organizations of a user, with their role in each. */
  async membershipsOf(userId: string): Promise<Record<string, UserRole>> {
    const rows = await this.#db
      .select({ id: organizationMembers.organizationId, role: organizationMembers.role })
      .from(organizationMembers)
      .where(eq(organizationMembers.userId, userId));
    return Object.fromEntries(rows.map(({ id, role }) => [id, role]));
  }

  async listMembers(organizationId: string): Promise<OrganizationMember[]> {
    return this.#db
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        role: organizationMembers.role,
        disabledAt: users.disabledAt,
      })
      .from(organizationMembers)
      .innerJoin(users, eq(users.id, organizationMembers.userId))
      .where(eq(organizationMembers.organizationId, organizationId))
      .orderBy(asc(users.name));
  }

  /** Adds the user with this email address, or changes their role. Null if there is no such user. */
  async setMemberByEmail(
    organizationId: string,
    email: string,
    role: UserRole,
  ): Promise<string | null> {
    const [user] = await this.#db.select().from(users).where(eq(users.email, email));
    if (!user) return null;
    await this.#db
      .insert(organizationMembers)
      .values({ organizationId, userId: user.id, role })
      .onConflictDoUpdate({
        target: [organizationMembers.organizationId, organizationMembers.userId],
        set: { role },
      });
    return user.id;
  }

  /** Returns false if the user is not a member. */
  async setRole(organizationId: string, userId: string, role: UserRole): Promise<boolean> {
    if (!isUuid(userId)) return false;
    const updated = await this.#db
      .update(organizationMembers)
      .set({ role })
      .where(isMember(organizationId, userId))
      .returning({ userId: organizationMembers.userId });
    return updated.length > 0;
  }

  async removeMember(organizationId: string, userId: string): Promise<boolean> {
    if (!isUuid(userId)) return false;
    const removed = await this.#db
      .delete(organizationMembers)
      .where(isMember(organizationId, userId))
      .returning({ userId: organizationMembers.userId });
    return removed.length > 0;
  }
}

const isMember = (organizationId: string, userId: string) =>
  and(
    eq(organizationMembers.organizationId, organizationId),
    eq(organizationMembers.userId, userId),
  );
