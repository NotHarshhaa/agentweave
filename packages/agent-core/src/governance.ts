import { z } from "zod";
import { AgentWeaveError } from "./errors.js";
import type { JsonValue } from "./json.js";

/** What a model costs, in US dollars per million tokens. */
export const modelPriceSchema = z.strictObject({
  provider: z.string().trim().min(1).max(100),
  modelId: z.string().trim().min(1).max(200),
  inputPerMillion: z.number().min(0).max(1_000_000),
  outputPerMillion: z.number().min(0).max(1_000_000),
});

export type ModelPrice = z.output<typeof modelPriceSchema>;

export interface ModelPriceRecord extends ModelPrice {
  updatedBy: string;
  updatedAt: Date;
}

/** Days and months start at midnight UTC. */
export const budgetPeriods = ["day", "month"] as const;
export type BudgetPeriod = (typeof budgetPeriods)[number];

const limitSchema = z.number().positive().max(1_000_000_000);

export const budgetInputSchema = z
  .strictObject({
    /** Null for the whole organization. */
    projectId: z.string().nullable().default(null),
    /** Null for all agents of the project. */
    agentId: z.string().nullable().default(null),
    period: z.enum(budgetPeriods),
    /** In US dollars. */
    limit: limitSchema,
  })
  .refine(({ projectId, agentId }) => agentId === null || projectId !== null, {
    message: "A budget for an agent needs its project",
    path: ["agentId"],
  });
export const budgetChangeSchema = z.strictObject({ limit: limitSchema });

export type BudgetInput = z.output<typeof budgetInputSchema>;

/** The most that may be spent in a period. When it is used up, no more model calls are made. */
export interface BudgetRecord extends BudgetInput {
  id: string;
  organizationId: string;
  createdBy: string;
  createdAt: Date;
  /** In the current period, in US dollars. */
  spent: number;
}

/** Knows which budgets apply to an agent. `BudgetStore` in packages/database does. */
export interface BudgetGuard {
  /** A budget that is used up and applies to the agent, or null if there is none. */
  findExhausted(projectId: string, agentId: string): Promise<BudgetRecord | null>;
}

export class BudgetExhaustedError extends AgentWeaveError {
  constructor(budget: BudgetRecord) {
    super("budget_exhausted", describeExhausted(budget));
  }
}

function describeExhausted({ projectId, agentId, period, limit, spent }: BudgetRecord): string {
  const scope = agentId
    ? `the agent "${agentId}"`
    : projectId
      ? `the project "${projectId}"`
      : "the organization";
  const name = period === "day" ? "daily" : "monthly";
  // Tiny amounts would be rounded to nothing.
  const amount = spent >= 0.01 ? spent.toFixed(2) : String(Number(spent.toPrecision(2)));
  return `The ${name} budget of $${limit} for ${scope} is used up ($${amount} spent).`;
}

export interface AuditActor {
  type: "user" | "api_key" | "system";
  /** Of the user or the API key. */
  id: string | null;
  name: string;
}

export interface AuditEntry {
  actor: AuditActor;
  /** What was done, such as "agent.published". */
  action: string;
  /** Id of what it was done to. */
  target: string | null;
  /** Null for what concerns the whole installation. */
  organizationId: string | null;
  projectId: string | null;
  /** Never holds secrets or what was said to an agent. */
  details: Record<string, JsonValue>;
}

export interface AuditRecord extends AuditEntry {
  /** Later entries have a higher one. */
  id: number;
  at: Date;
}

export interface AuditFilter {
  organizationIds?: readonly string[] | undefined;
  projectId?: string | undefined;
  action?: string | undefined;
  /** Continues after the entry with this id, towards older ones. */
  before?: number | undefined;
  /** Defaults to 50. */
  limit?: number | undefined;
}
