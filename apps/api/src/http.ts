import { UnknownToolError } from "@agentweave/tool-registry";
import type { AuditEntry, JsonValue, UserRole } from "@agentweave/agent-core";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";

export const BASE = "/api/v1";

/** The header that says which project a request is about. */
export const PROJECT_HEADER = "x-agentweave-project";

/** Who is calling. */
export interface Caller {
  /** Of the user or the API key. */
  id: string;
  name: string;
  /** Admins can do everything. What members can do depends on the two fields below. */
  role: UserRole;
  /** Null for an API key. */
  userId: string | null;
  /** The only project that an API key can use, or null if it is not limited to one. */
  projectId: string | null;
  /** The organizations that a user belongs to, with their role in each. */
  organizations: Readonly<Record<string, UserRole>>;
}

/** What a request has changed. The caller is added if no other actor is given. */
export type AuditNote = Pick<AuditEntry, "action" | "target"> &
  Partial<Pick<AuditEntry, "actor" | "details" | "organizationId" | "projectId">>;

export interface Env {
  Variables: { caller: Caller; audit: AuditNote[] };
}

/**
 * Notes a change for the audit log. Every handler that changes something calls this once it has
 * done so. Details must not hold secrets, or what was said to an agent.
 */
export function audit(
  c: Context<Env>,
  action: string,
  target: string | null,
  details: Record<string, JsonValue> = {},
  scope: Pick<AuditNote, "actor" | "organizationId" | "projectId"> = {},
): void {
  c.get("audit").push({ action, target, details, ...scope });
}

/** An error whose message is meant for the caller. */
export class ApiError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: string;

  constructor(status: ContentfulStatusCode, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function fail(c: Context, status: ContentfulStatusCode, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

/** The secret that a request was sent with, or null. */
export function bearerToken(c: Context): string | null {
  return /^Bearer +(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1] ?? null;
}

export function requireAdmin(c: Context<Env>): void {
  if (c.get("caller").role !== "admin") {
    throw new ApiError(403, "admin_required", "Only an admin can do this.");
  }
}

/** For what the admins of an organization manage. Others do not learn whether it exists. */
export function requireOrganizationAdmin(c: Context<Env>, organizationId: string): void {
  const { role, organizations } = c.get("caller");
  if (role === "admin" || organizations[organizationId] === "admin") return;
  if (organizations[organizationId]) {
    throw new ApiError(403, "admin_required", "Only an admin of the organization can do this.");
  }
  throw organizationNotFound();
}

export const organizationNotFound = () =>
  new ApiError(404, "organization_not_found", "There is no such organization.");

export async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  const body: unknown = await c.req.json().catch(() => undefined);
  if (body === undefined) throw new ApiError(400, "invalid_request", "The body must be JSON.");
  return check(schema, body);
}

export function readQuery<T extends z.ZodType>(c: Context, schema: T): z.output<T> {
  return check(schema, c.req.query());
}

function check<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, "invalid_request", z.prettifyError(result.error));
  return result.data;
}

/** For agents whose tools may be gone, for example because their MCP server was removed. */
export async function explainMissingTools<T>(
  status: 400 | 409,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof UnknownToolError) throw new ApiError(status, error.code, error.message);
    throw error;
  }
}
