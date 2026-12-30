import type { AuditEntry, AuditFilter, AuditRecord } from "@agentweave/agent-core";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import type { Database } from "./client.js";
import { auditEvents } from "./schema.js";
import { storable } from "./storable.js";

/** Who changed what. Entries can be added and read, but not changed. */
export class AuditLog {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  async record(entries: readonly AuditEntry[]): Promise<void> {
    if (entries.length === 0) return;
    await this.#db.insert(auditEvents).values(entries.map((entry) => storable(entry)));
  }

  /** Newest first. */
  async list({ organizationIds, projectId, action, before, limit = 50 }: AuditFilter = {}): Promise<
    AuditRecord[]
  > {
    return this.#db
      .select()
      .from(auditEvents)
      .where(
        and(
          organizationIds && inArray(auditEvents.organizationId, [...organizationIds]),
          projectId === undefined ? undefined : eq(auditEvents.projectId, projectId),
          action === undefined ? undefined : eq(auditEvents.action, action),
          before === undefined ? undefined : lt(auditEvents.id, before),
        ),
      )
      .orderBy(desc(auditEvents.id))
      .limit(limit);
  }
}
