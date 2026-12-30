import { describe, expect, it } from "vitest";
import {
  compareEvaluations,
  datasetSchema,
  gradeCase,
  planEvaluation,
  readVerdict,
} from "../src/index.js";
import type {
  DatasetInput,
  EvaluationCaseState,
  EvaluationCaseStatus,
  EvaluationExecution,
  EvaluationRunRecord,
} from "../src/index.js";

const judge = { provider: "google", modelId: "judge" };
const dataset = (cases: DatasetInput["cases"]) =>
  datasetSchema.parse({ id: "support", name: "Support", judge, cases });
const contains = (id: string, value = "yes"): DatasetInput["cases"][number] => ({
  id,
  input: { prompt: `Question ${id}` },
  checks: [{ type: "contains", value }],
});
const judged: DatasetInput["cases"][number] = {
  id: "polite",
  input: { prompt: "Hello" },
  checks: [{ type: "judge", criteria: "Is polite" }],
};
const done = (output: string | null, more: Partial<EvaluationExecution> = {}) => ({
  executionId: "e",
  status: "completed" as const,
  output,
  error: null,
  usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
  startedAt: new Date(1000),
  completedAt: new Date(3500),
  tools: [],
  ...more,
});
const state = (
  agent: EvaluationExecution,
  ...judges: EvaluationExecution[]
): EvaluationCaseState => ({ agent, judges: new Map(judges.entries()) });

describe("datasets", () => {
  it("need unique cases, and a judge if a check uses one", () => {
    expect(() => dataset([contains("a"), contains("a")])).toThrow("unique");
    expect(() => datasetSchema.parse({ id: "x", name: "X", cases: [judged] })).toThrow("judge");
  });
});

describe("planEvaluation", () => {
  const five = dataset(["a", "b", "c", "d", "e"].map((id) => contains(id)));

  it("starts as many cases as may run at once", () => {
    const first = planEvaluation(five, new Map(), 2);
    expect(first).toMatchObject({ done: false, start: [{ caseId: "a" }, { caseId: "b" }] });
    const states = new Map([
      ["a", state(done("yes"))],
      ["b", state(done(null, { status: "running" }))],
    ]);
    expect(planEvaluation(five, states, 2).start.map(({ caseId }) => caseId)).toEqual(["c"]);
  });

  it("asks the judge once the agent has answered, before new cases begin", () => {
    const both = dataset([judged, contains("a")]);
    const { start } = planEvaluation(both, new Map([["polite", state(done("Hi!"))]]), 1);
    expect(start).toMatchObject([{ caseId: "polite", check: 0 }]);
    expect(JSON.parse(start[0]!.input.prompt)).toEqual({
      criteria: "Is polite",
      question: "Hello",
      answer: "Hi!",
    });
  });

  it("does not judge what was never answered, and is done when nothing is left", () => {
    const only = dataset([judged]);
    const failed = new Map([["polite", state(done(null, { status: "failed" }))]]);
    expect(planEvaluation(only, failed)).toEqual({ done: true, start: [] });
    const judging = state(done("Hi"), done(null, { status: "running" }));
    expect(planEvaluation(only, new Map([["polite", judging]]))).toEqual({
      done: false,
      start: [],
    });
    const judgedNow = state(done("Hi"), done("PASS"));
    expect(planEvaluation(only, new Map([["polite", judgedNow]])).done).toBe(true);
  });
});

describe("gradeCase", () => {
  const grade = (checks: DatasetInput["cases"][number]["checks"], given?: EvaluationCaseState) =>
    gradeCase(dataset([{ id: "a", input: { prompt: "?" }, checks }]).cases[0]!, given);

  it.each([
    [{ type: "contains", value: "PARIS" }, true],
    [{ type: "contains", value: "Rome" }, false],
    [{ type: "not_contains", value: "rome" }, true],
    [{ type: "equals", value: "it is Paris." }, true],
    [{ type: "equals", value: "Paris" }, false],
    [{ type: "calls_tool", tool: "search" }, true],
    [{ type: "avoids_tool", tool: "search" }, false],
    [{ type: "avoids_tool", tool: "refund" }, true],
  ] as const)("checks %o", (check, passed) => {
    const result = grade([check], state(done(" It is Paris. ", { tools: ["search"] })));
    expect(result.checks[0]?.passed).toBe(passed);
    expect(result.status).toBe(passed ? "passed" : "failed");
    expect(result.durationMs).toBe(2500);
  });

  it("tells wrong answers from missing ones", () => {
    const check = { type: "contains", value: "x" } as const;
    const error = { code: "timeout", message: "Too slow" };
    expect(grade([check])).toMatchObject({ status: "pending" });
    expect(grade([check], state(done(null, { status: "waiting" })))).toMatchObject({
      status: "running",
    });
    expect(grade([check], state(done(null, { status: "failed", error })))).toMatchObject({
      status: "error",
      error,
      checks: [{ passed: null }],
    });
  });

  it("follows the judge, and says when it was unclear", () => {
    const check = { type: "judge", criteria: "c" } as const;
    const verdict = (output: string | null, more = {}) =>
      grade([check], state(done("Hi"), done(output, more)));
    expect(verdict("FAIL: It is rude.")).toMatchObject({
      status: "failed",
      checks: [{ passed: false, reason: "It is rude." }],
    });
    expect(verdict("Maybe")).toMatchObject({ status: "error", checks: [{ passed: null }] });
    expect(verdict(null, { status: "running" })).toMatchObject({ status: "running" });
    expect(grade([check], state(done("Hi"))).status).toBe("running");
  });
});

describe("readVerdict", () => {
  it.each([
    ["PASS", true, ""],
    ["**PASS** - It is fine.", true, "It is fine."],
    ["fail\nToo long.", false, "Too long."],
  ])("reads %j", (reply, passed, reason) => {
    expect(readVerdict(reply)).toEqual({ passed, reason });
  });

  it.each(["", "PASSING", "I think it should PASS"])("does not guess from %j", (reply) => {
    expect(readVerdict(reply)).toBeNull();
  });
});

describe("compareEvaluations", () => {
  const run = (id: string, results: Record<string, EvaluationCaseStatus>, value?: string) =>
    ({
      id,
      dataset: dataset(Object.keys(results).map((caseId) => contains(caseId, value))),
      cases: Object.entries(results).map(([caseId, status]) => ({ id: caseId, status })),
    }) as EvaluationRunRecord;

  it("finds what got worse and what got better", () => {
    const before = run("1", { a: "passed", b: "failed", c: "passed", d: "passed" });
    const after = run("2", { a: "passed", b: "passed", c: "failed", d: "error", e: "failed" });
    expect(compareEvaluations(before, after)).toEqual({
      baselineId: "1",
      cases: [
        { id: "a", before: "passed", change: "same" },
        { id: "b", before: "failed", change: "fixed" },
        { id: "c", before: "passed", change: "regressed" },
        { id: "d", before: "passed", change: "regressed" },
        { id: "e", before: null, change: "new" },
      ],
      regressed: 2,
      fixed: 1,
    });
  });

  it("does not blame the agent when the case itself has changed", () => {
    const comparison = compareEvaluations(
      run("1", { a: "passed" }),
      run("2", { a: "failed" }, "other"),
    );
    expect(comparison).toMatchObject({ regressed: 0, cases: [{ change: "changed" }] });
  });
});
