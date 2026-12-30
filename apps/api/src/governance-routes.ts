import {
  budgetChangeSchema,
  budgetInputSchema,
  budgetPeriods,
  modelPriceSchema,
} from "@agentweave/agent-core";
import type {
  AuditLog,
  BudgetStore,
  OrganizationStore,
  PriceStore,
  UsageStore,
} from "@agentweave/database";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import {
  ApiError,
  audit,
  organizationNotFound,
  readBody,
  readQuery,
  requireAdmin,
  requireOrganizationAdmin,
} from "./http.js";
import type { Env } from "./http.js";

export interface GovernanceOptions {
  organizations: OrganizationStore;
  audit: Pick<AuditLog, "list" | "record">;
  budgets: Pick<BudgetStore, "create" | "delete" | "get" | "list" | "listForProject" | "setLimit">;
  prices: PriceStore;
  usage: UsageStore;
}

export const usageQuerySchema = z.strictObject({
  days: z.coerce.number().int().min(1).max(366).default(30),
});
const priceKeySchema = modelPriceSchema.pick({ provider: true, modelId: true });
const auditQuerySchema = z.strictObject({
  organizationId: z.string().optional(),
  projectId: z.string().optional(),
  action: z.string().optional(),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** What models cost. The same for everybody, so only admins can change it. */
export function priceRoutes({ prices }: GovernanceOptions): Hono<Env> {
  const app = new Hono<Env>();

  app.get("/", async (c) => {
    requireAdmin(c);
    const [known, missing] = await Promise.all([prices.list(), prices.listMissing()]);
    return c.json({ prices: known, missing });
  });

  app.put("/", async (c) => {
    requireAdmin(c);
    const price = await readBody(c, modelPriceSchema);
    const saved = await prices.set(price, c.get("caller").name);
    const { inputPerMillion, outputPerMillion } = price;
    audit(c, "price.set", nameOf(price), { inputPerMillion, outputPerMillion });
    return c.json(saved);
  });

  // The model is in the query, because its name can contain slashes.
  app.delete("/", async (c) => {
    requireAdmin(c);
    const key = readQuery(c, priceKeySchema);
    if (!(await prices.delete(key.provider, key.modelId))) {
      throw new ApiError(404, "price_not_found", "This model has no price.");
    }
    audit(c, "price.removed", nameOf(key));
    return c.body(null, 204);
  });

  return app;
}

const nameOf = ({ provider, modelId }: { provider: string; modelId: string }) =>
  `${provider}/${modelId}`;

/** What an organization uses, and the most that it may spend. */
export function spendingRoutes({ organizations, budgets, usage }: GovernanceOptions): Hono<Env> {
  const app = new Hono<Env>();
  const budgetNotFound = () => new ApiError(404, "budget_not_found", "There is no such budget.");

  app.get("/:id/usage", async (c) => {
    const organizationId = await managed(c);
    const { days } = readQuery(c, usageQuerySchema);
    return c.json(await usage.report({ organizationId }, days));
  });

  app.get("/:id/budgets", async (c) =>
    c.json({ budgets: await budgets.list(await managed(c)), periods: budgetPeriods }),
  );

  app.post("/:id/budgets", async (c) => {
    const organizationId = await managed(c);
    const input = await readBody(c, budgetInputSchema);
    if (input.projectId === null) requireAdmin(c);
    else if ((await organizations.getProject(input.projectId))?.organizationId !== organizationId) {
      throw new ApiError(400, "project_not_found", "The organization has no such project.");
    }
    const created = await budgets.create(organizationId, input, c.get("caller").name);
    if (!created) {
      const message = "There is already a budget for this and the same period. Change that one.";
      throw new ApiError(409, "budget_exists", message);
    }
    const { projectId, agentId, period, limit } = created;
    const scope = { organizationId, projectId };
    audit(c, "budget.created", created.id, { agentId, period, limit }, scope);
    return c.json(created, 201);
  });

  app.put("/:id/budgets/:budgetId", async (c) => {
    const { id: budgetId, limit: before, organizationId, projectId } = await findBudget(c);
    const { limit } = await readBody(c, budgetChangeSchema);
    const updated = await budgets.setLimit(budgetId, limit);
    if (!updated) throw budgetNotFound();
    audit(c, "budget.updated", budgetId, { before, limit }, { organizationId, projectId });
    return c.json(updated);
  });

  app.delete("/:id/budgets/:budgetId", async (c) => {
    const { id: budgetId, limit, organizationId, projectId } = await findBudget(c);
    if (!(await budgets.delete(budgetId))) throw budgetNotFound();
    audit(c, "budget.deleted", budgetId, { limit }, { organizationId, projectId });
    return c.body(null, 204);
  });

  async function managed(c: Context<Env>): Promise<string> {
    const id = c.req.param("id") ?? "";
    requireOrganizationAdmin(c, id);
    if (!(await organizations.get(id))) throw organizationNotFound();
    return id;
  }

  async function findBudget(c: Context<Env>) {
    const organizationId = await managed(c);
    const budget = await budgets.get(c.req.param("budgetId") ?? "");
    if (budget?.organizationId !== organizationId) throw budgetNotFound();
    // Otherwise an organization could lift the limit that it was given.
    if (budget.projectId === null) requireAdmin(c);
    return budget;
  }

  return app;
}

/** Who changed what. Admins see everything, and those of an organization what concerns it. */
export function auditRoutes({ audit: log }: GovernanceOptions): Hono<Env> {
  const app = new Hono<Env>();

  app.get("/", async (c) => {
    const { organizationId, ...filter } = readQuery(c, auditQuerySchema);
    const { role, organizations } = c.get("caller");
    let organizationIds: string[] | undefined;
    if (organizationId !== undefined) {
      requireOrganizationAdmin(c, organizationId);
      organizationIds = [organizationId];
    } else if (role !== "admin") {
      organizationIds = Object.keys(organizations).filter((id) => organizations[id] === "admin");
      if (organizationIds.length === 0) requireAdmin(c);
    }
    return c.json({ events: await log.list({ ...filter, organizationIds }) });
  });

  return app;
}
