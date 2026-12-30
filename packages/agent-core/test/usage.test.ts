import { describe, expect, it } from "vitest";
import { costOf, reportUsage } from "../src/index.js";
import type { UsageRow } from "../src/index.js";

const row = (values: Partial<UsageRow>): UsageRow => ({
  day: "2026-01-31",
  projectId: "shop",
  agentId: "support",
  provider: "openai",
  modelId: "small",
  calls: 1,
  callsWithoutPrice: 0,
  inputTokens: 10,
  outputTokens: 5,
  cost: 1,
  ...values,
});
const healthy = { projectId: "shop", runs: 4, failed: 1, medianMs: 100, p95Ms: 900 };

describe("the usage report", () => {
  it("prices input and output tokens by the million", () => {
    const price = { inputPerMillion: 2, outputPerMillion: 10 };
    expect(costOf({ inputTokens: 500_000, outputTokens: 100_000 }, price)).toBe(2);
  });

  it("adds up the same calls by day, project, agent and model", () => {
    const report = reportUsage({
      from: "2026-01-30",
      to: "2026-02-01",
      rows: [
        row({}),
        row({ day: "2026-02-01", projectId: "lab", cost: 3 }),
        row({ modelId: "large", cost: 0, callsWithoutPrice: 1 }),
      ],
      health: [
        { ...healthy, agentId: "support" },
        { ...healthy, agentId: "never-answered" },
      ],
      errors: [{ code: "timeout", count: 1 }],
    });
    expect(report.totals).toEqual({
      calls: 3,
      callsWithoutPrice: 1,
      inputTokens: 30,
      outputTokens: 15,
      cost: 4,
    });
    // Days without calls are there too, so that a chart has no gaps.
    expect(report.days.map(({ day, cost }) => [day, cost])).toEqual([
      ["2026-01-30", 0],
      ["2026-01-31", 1],
      ["2026-02-01", 3],
    ]);
    expect(report.projects.map(({ projectId, cost }) => [projectId, cost])).toEqual([
      ["lab", 3],
      ["shop", 1],
    ]);
    // Agents with the same id in different projects are different agents.
    expect(report.agents.map((agent) => [agent.projectId, agent.agentId, agent.runs])).toEqual([
      ["lab", "support", 0],
      ["shop", "support", 4],
      ["shop", "never-answered", 4],
    ]);
    expect(report.models.map(({ modelId, calls }) => [modelId, calls])).toEqual([
      ["small", 2],
      ["large", 1],
    ]);
  });
});
