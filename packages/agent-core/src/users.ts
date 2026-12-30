import { z } from "zod";

/** Members build and run agents. Admins also manage users, API keys and MCP servers. */
export const userRoles = ["admin", "member"] as const;
export type UserRole = (typeof userRoles)[number];

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter an email address").max(320));

/** Long rather than complicated, as NIST recommends. The upper limit bounds the work of hashing. */
export const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters")
  .max(200, "Use at most 200 characters");

export const userNameSchema = z.string().trim().min(1, "Enter a name").max(200);

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: Date;
  /** Users who are disabled cannot sign in. */
  disabledAt: Date | null;
}

/** A link with which somebody can join, or set a new password. */
export interface InviteRecord {
  id: string;
  role: UserRole;
  /** Set if the link is for a new password. */
  userId: string | null;
  createdBy: string;
  createdAt: Date;
  expiresAt: Date;
}
