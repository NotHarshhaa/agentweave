import { reportUsage } from "@agentweave/agent-core";
import type { UsageReport } from "@agentweave/agent-core";
import { and, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Database } from "./client.js";
import { agentVersions, executions, modelCalls, projects } from "./schema.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const day = (at: Date) => at.toISOString().slice(0, 10);

export type UsageScope = { projectId: string } | { organizationId: string };

/** What was used and spent, and how runs went. */
export class UsageStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Covers the given number of days up to today, in UTC. */
  async report(scope: UsageScope, days: number): Promise<UsageReport> {
    const now = Date.now();
    const from = day(new Date(now - (days - 1) * DAY_MS));
    const since = new Date(from);
    const inScope = (column: AnyPgColumn) =>
      "projectId" in scope
        ? eq(column, scope.projectId)
        : inArray(
            column,
            this.#db
              .select({ id: projects.id })
              .from(projects)
              .where(eq(projects.organizationId, scope.organizationId)),
          );

    const usedDay = sql<string>`to_char(${modelCalls.at} at time zone 'utc', 'YYYY-MM-DD')`;
    const sum = (column: AnyPgColumn) => sql`coalesce(sum(${column}), 0)`.mapWith(Number);
    const runs = and(inScope(executions.projectId), gte(executions.createdAt, since));
    const durationMs = sql`extract(epoch from ${executions.completedAt} - ${executions.startedAt}) * 1000`;
    const percentile = (fraction: number) =>
      sql<
        number | null
      >`percentile_cont(${sql.raw(String(fraction))}) within group (order by ${durationMs})::float8`;
    const errorCode = sql<string>`coalesce(${executions.error} ->> 'code', 'unknown')`;

    const [rows, health, errors] = await Promise.all([
      this.#db
        .select({
          day: usedDay,
          projectId: modelCalls.projectId,
          agentId: modelCalls.agentId,
          provider: modelCalls.provider,
          modelId: modelCalls.modelId,
          calls: count(),
          callsWithoutPrice: sql`count(*) filter (where ${modelCalls.cost} is null)`.mapWith(
            Number,
          ),
          inputTokens: sum(modelCalls.inputTokens),
          outputTokens: sum(modelCalls.outputTokens),
          cost: sum(modelCalls.cost),
        })
        .from(modelCalls)
        .where(and(inScope(modelCalls.projectId), gte(modelCalls.at, since)))
        .groupBy(
          usedDay,
          modelCalls.projectId,
          modelCalls.agentId,
          modelCalls.provider,
          modelCalls.modelId,
        ),
      this.#db
        .select({
          projectId: executions.projectId,
          agentId: agentVersions.agentId,
          runs: count(),
          failed: sql`count(*) filter (where ${executions.status} = 'failed')`.mapWith(Number),
          medianMs: percentile(0.5),
          p95Ms: percentile(0.95),
        })
        .from(executions)
        .innerJoin(agentVersions, eq(agentVersions.id, executions.agentVersionId))
        .where(runs)
        .groupBy(executions.projectId, agentVersions.agentId),
      this.#db
        .select({ code: errorCode, count: count() })
        .from(executions)
        .where(and(runs, eq(executions.status, "failed")))
        .groupBy(errorCode)
        .orderBy(desc(count()))
        .limit(10),
    ]);
    return reportUsage({ from, to: day(new Date(now)), rows, health, errors });
  }
}
