import type { ModelPrice } from "./governance.js";
import type { TokenUsage } from "./execution.js";

/** What tokens cost, in US dollars. Counts cached tokens like any others, so it is an upper bound. */
export function costOf(
  { inputTokens, outputTokens }: Pick<TokenUsage, "inputTokens" | "outputTokens">,
  price: Pick<ModelPrice, "inputPerMillion" | "outputPerMillion">,
): number {
  return (inputTokens * price.inputPerMillion + outputTokens * price.outputPerMillion) / 1_000_000;
}

export interface UsageAmounts {
  /** Model calls that gave an answer. */
  calls: number;
  /** Those of them whose model had no price. Their cost is not included. */
  callsWithoutPrice: number;
  inputTokens: number;
  outputTokens: number;
  /** In US dollars. */
  cost: number;
}

/** The model calls of one day that have all of these in common. */
export interface UsageRow extends UsageAmounts {
  /** In UTC, such as "2026-01-31". */
  day: string;
  projectId: string;
  agentId: string;
  provider: string;
  modelId: string;
}

/** How the runs of an agent went. */
export interface AgentHealth {
  projectId: string;
  agentId: string;
  runs: number;
  failed: number;
  /** Of the runs that have ended, including the time they waited for a person. */
  medianMs: number | null;
  p95Ms: number | null;
}

export interface UsageReport {
  totals: UsageAmounts;
  /** Every day of the period, oldest first. */
  days: (UsageAmounts & { day: string })[];
  /** The most expensive first, as in the lists below. */
  projects: (UsageAmounts & { projectId: string })[];
  agents: (UsageAmounts & AgentHealth)[];
  models: (UsageAmounts & { provider: string; modelId: string })[];
  /** Why runs failed, the most frequent first. */
  errors: { code: string; count: number }[];
}

export interface UsageData {
  /** The first and the last day, both included. */
  from: string;
  to: string;
  rows: readonly UsageRow[];
  health: readonly AgentHealth[];
  errors: UsageReport["errors"];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const nothing = (): UsageAmounts => ({
  calls: 0,
  callsWithoutPrice: 0,
  inputTokens: 0,
  outputTokens: 0,
  cost: 0,
});

/** Adds up the same numbers in the ways that people ask for them. */
export function reportUsage({ from, to, rows, health, errors }: UsageData): UsageReport {
  const totals = nothing();
  const days = new Map<string, UsageAmounts & { day: string }>();
  for (let at = Date.parse(from); at <= Date.parse(to); at += DAY_MS) {
    const day = new Date(at).toISOString().slice(0, 10);
    days.set(day, { day, ...nothing() });
  }
  const projects = new Map<string, UsageReport["projects"][number]>();
  const agents = new Map(
    health.map((agent) => [
      JSON.stringify([agent.projectId, agent.agentId]),
      { ...agent, ...nothing() },
    ]),
  );
  const models = new Map<string, UsageReport["models"][number]>();

  for (const row of rows) {
    const { day, projectId, agentId, provider, modelId } = row;
    const without = { runs: 0, failed: 0, medianMs: null, p95Ms: null };
    add(totals, row);
    add(entry(days, day, { day, ...nothing() }), row);
    add(entry(projects, projectId, { projectId, ...nothing() }), row);
    add(
      entry(agents, JSON.stringify([projectId, agentId]), {
        projectId,
        agentId,
        ...without,
        ...nothing(),
      }),
      row,
    );
    add(
      entry(models, JSON.stringify([provider, modelId]), { provider, modelId, ...nothing() }),
      row,
    );
  }
  return {
    totals,
    days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
    projects: [...projects.values()].sort(byCost),
    agents: [...agents.values()].sort((a, b) => byCost(a, b) || b.runs - a.runs),
    models: [...models.values()].sort(byCost),
    errors,
  };
}

const byCost = (a: UsageAmounts, b: UsageAmounts) => b.cost - a.cost || b.calls - a.calls;

function entry<T>(map: Map<string, T>, key: string, initial: T): T {
  const found = map.get(key);
  if (found) return found;
  map.set(key, initial);
  return initial;
}

function add(to: UsageAmounts, amounts: UsageAmounts): void {
  to.calls += amounts.calls;
  to.callsWithoutPrice += amounts.callsWithoutPrice;
  to.inputTokens += amounts.inputTokens;
  to.outputTokens += amounts.outputTokens;
  to.cost += amounts.cost;
}
