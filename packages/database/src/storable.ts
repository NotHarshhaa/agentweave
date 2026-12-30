import { toJsonValue } from "@agentweave/agent-core";

/** Replaces the characters that PostgreSQL rejects in text and jsonb. */
export function storable<T>(value: T): T {
  return toJsonValue(value) as T;
}
