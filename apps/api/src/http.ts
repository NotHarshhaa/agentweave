import { UnknownToolError } from "@agentweave/tool-registry";
import type { UserRole } from "@agentweave/agent-core";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";

export const BASE = "/api/v1";

/** Who is calling. Admins can also change what others may use. */
export interface Caller {
  name: string;
  role: UserRole;
  /** Null for an API key. */
  userId: string | null;
}

export interface Env {
  Variables: { caller: Caller };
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
