import { z } from "zod";
import type { UserRole } from "./users.js";

/** Everything belongs to a project. This one always exists, for those who need no other. */
export const DEFAULT_PROJECT_ID = "default";
export const DEFAULT_ORGANIZATION_ID = "default";

const slugSchema = z
  .string()
  .max(60)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Ids are lowercase slugs, such as "support"');
const nameSchema = z.string().trim().min(1, "Enter a name").max(200);

export const organizationInputSchema = z.strictObject({ id: slugSchema, name: nameSchema });
export const organizationChangeSchema = z.strictObject({ name: nameSchema });
export const projectInputSchema = z.strictObject({ id: slugSchema, name: nameSchema });
export const projectChangeSchema = z.strictObject({
  name: nameSchema.optional(),
  /** Archived projects keep their data, but nobody can use them until they are restored. */
  archived: z.boolean().optional(),
});

export type OrganizationInput = z.output<typeof organizationInputSchema>;
export type ProjectInput = z.output<typeof projectInputSchema>;
export type ProjectChange = z.output<typeof projectChangeSchema>;

/** People who work together, and their projects. */
export interface OrganizationRecord extends OrganizationInput {
  createdAt: Date;
}

/** Keeps agents, runs and all other data apart from those of other projects. */
export interface ProjectRecord extends ProjectInput {
  organizationId: string;
  createdAt: Date;
  archivedAt: Date | null;
}

/** Members can use all projects of the organization. Its admins also manage it. */
export interface OrganizationMember {
  userId: string;
  name: string;
  email: string;
  role: UserRole;
  /** Disabled users cannot sign in. */
  disabledAt: Date | null;
}
