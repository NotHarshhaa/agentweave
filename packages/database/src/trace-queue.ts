import type { ExecutionRecord } from "@agentweave/agent-core";
import { and, asc, gt, inArray, isNull } from "drizzle-orm";
import type { Database } from "./client.js";
import { PostgresExecutionStore } from "./execution-store.js";
import { executions } from "./schema.js";

/** Runs that have ended, and whose trace has not been sent yet. */
export class TraceQueue {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /**
   * Hands some of them to `send`, and marks them as sent unless it rejects. Several workers can do
   * this at the same time without sending the same trace twice. Returns how many there were.
   */
  async take(
    { since, limit }: { since: Date; limit: number },
    send: (runs: ExecutionRecord[], store: PostgresExecutionStore) => Promise<void>,
  ): Promise<number> {
    return this.#db.transaction(async (tx) => {
      // The locks also hold back other workers while this one sends.
      const rows = await tx
        .select({ id: executions.id })
        .from(executions)
        .where(and(isNull(executions.traceExportedAt), gt(executions.completedAt, since)))
        .orderBy(asc(executions.completedAt))
        .limit(limit)
        .for("update", { skipLocked: true });
      if (rows.length === 0) return 0;
      const store = new PostgresExecutionStore(tx);
      const runs: ExecutionRecord[] = [];
      for (const { id } of rows) runs.push((await store.getExecution(id))!);
      await send(runs, store);
      await tx
        .update(executions)
        .set({ traceExportedAt: new Date() })
        .where(
          inArray(
            executions.id,
            rows.map(({ id }) => id),
          ),
        );
      return rows.length;
    });
  }
}
