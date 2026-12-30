import { randomUUID } from "node:crypto";
import type { BudgetGuard, BudgetInput, BudgetRecord } from "@agentweave/agent-core";
import { and, asc, eq, getTableColumns, isNull, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Database } from "./client.js";
import { budgets, modelCalls, projects } from "./schema.js";
import { isUuid } from "./uuid.js";

/** What the budget's agents have spent since its day or month began, in UTC. */
const spentSum = sql`coalesce((
  select sum(${modelCalls.cost}) from ${modelCalls}
  where ${modelCalls.projectId} in (
      select ${projects.id} from ${projects}
      where ${projects.organizationId} = ${budgets.organizationId}
        and (${budgets.projectId} is null or ${projects.id} = ${budgets.projectId})
    )
    and (${budgets.agentId} is null or ${modelCalls.agentId} = ${budgets.agentId})
    and ${modelCalls.at} >= date_trunc(${budgets.period}, now() at time zone 'utc') at time zone 'utc'
), 0)`;
// Wrapped, because Drizzle leaves out the table names in fields of a select from one table.
const spent = sql`${spentSum}`.mapWith(Number);

export class BudgetStore implements BudgetGuard {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Returns null if there is already one for the same agents and period. */
  async create(
    organizationId: string,
    budget: BudgetInput,
    createdBy: string,
  ): Promise<BudgetRecord | null> {
    const id = randomUUID();
    const created = await this.#db
      .insert(budgets)
      .values({ id, organizationId, ...budget, createdBy })
      .onConflictDoNothing()
      .returning({ id: budgets.id });
    return created.length > 0 ? this.get(id) : null;
  }

  async get(id: string): Promise<BudgetRecord | null> {
    if (!isUuid(id)) return null;
    const [budget] = await this.#select(eq(budgets.id, id));
    return budget ?? null;
  }

  async list(organizationId: string): Promise<BudgetRecord[]> {
    return this.#select(eq(budgets.organizationId, organizationId));
  }

  /** Those that limit the project, including its organization's and those of its agents. */
  async listForProject(projectId: string): Promise<BudgetRecord[]> {
    return this.#select(appliesTo(projectId));
  }

  async findExhausted(projectId: string, agentId: string): Promise<BudgetRecord | null> {
    const applying = await this.#select(
      and(appliesTo(projectId), or(isNull(budgets.agentId), eq(budgets.agentId, agentId))),
    );
    return applying.find((budget) => budget.spent >= budget.limit) ?? null;
  }

  async setLimit(id: string, limit: number): Promise<BudgetRecord | null> {
    if (!isUuid(id)) return null;
    await this.#db.update(budgets).set({ limit }).where(eq(budgets.id, id));
    return this.get(id);
  }

  async delete(id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const deleted = await this.#db
      .delete(budgets)
      .where(eq(budgets.id, id))
      .returning({ id: budgets.id });
    return deleted.length > 0;
  }

  #select(which: SQL | undefined): Promise<BudgetRecord[]> {
    return this.#db
      .select({ ...getTableColumns(budgets), spent })
      .from(budgets)
      .where(which)
      .orderBy(asc(budgets.createdAt));
  }
}

const appliesTo = (projectId: string) =>
  and(
    sql`${budgets.organizationId} = (select ${projects.organizationId} from ${projects} where ${projects.id} = ${projectId})`,
    or(isNull(budgets.projectId), eq(budgets.projectId, projectId)),
  );
