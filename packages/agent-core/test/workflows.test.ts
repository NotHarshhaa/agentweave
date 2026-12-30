import { describe, expect, it } from "vitest";
import { planWorkflow, stepLevels, workflowDefinitionSchema } from "../src/index.js";
import type { WorkflowRunStepRecord } from "../src/index.js";

const step = (id: string, prompt: string, after: string[] = []) => ({
  id,
  agent: "a",
  prompt,
  after,
});
const define = (...steps: ReturnType<typeof step>[]) =>
  workflowDefinitionSchema.parse({ id: "w", name: "W", steps });
const diamond = define(
  step("join", "{{steps.left}} and {{ steps.right }}"),
  step("first", "About {{input}}"),
  step("left", "L {{steps.first}}"),
  step("right", "R", ["first"]),
);
const input = { prompt: "$& {{steps.left}}" };
const states = (done: Record<string, Partial<WorkflowRunStepRecord>>) =>
  new Map(
    Object.entries(done).map(([id, state]) => [
      id,
      { status: "completed" as const, output: null, error: null, ...state },
    ]),
  );

describe("workflow definitions", () => {
  it("find what can run at the same time", () => {
    const levels = stepLevels(diamond.steps)!;
    expect(levels.map((level) => level.map(({ id }) => id))).toEqual([
      ["first"],
      ["left", "right"],
      ["join"],
    ]);
  });

  it("are refused if they can never finish", () => {
    expect(() => define()).toThrow();
    expect(() => define(step("a", "x"), step("a", "y"))).toThrow("unique");
    expect(() => define(step("a", "{{steps.b}}"))).toThrow("does not exist");
    expect(() => define(step("a", "x", ["b"]))).toThrow("does not exist");
    expect(() => define(step("a", "{{steps.a}}"))).toThrow("circle");
    expect(() => define(step("a", "{{steps.b}}"), step("b", "x", ["a"]))).toThrow("circle");
  });
});

describe("planWorkflow", () => {
  it("starts each step once everything it needs is done", () => {
    // Text from the input and from answers is never read as a placeholder or a pattern.
    expect(planWorkflow(diamond, input, states({}))).toEqual({
      type: "continue",
      start: [{ stepId: "first", prompt: "About $& {{steps.left}}" }],
    });
    expect(planWorkflow(diamond, input, states({ first: { output: "{{input}}" } }))).toEqual({
      type: "continue",
      start: [
        { stepId: "left", prompt: "L {{input}}" },
        { stepId: "right", prompt: "R" },
      ],
    });
    const busy = states({ first: {}, left: { output: "1" }, right: { status: "running" } });
    expect(planWorkflow(diamond, input, busy)).toEqual({ type: "continue", start: [] });
  });

  it("ends with the answers that no other step used", () => {
    const done = { first: { output: "0" }, left: { output: "1" }, right: { output: "2" } };
    expect(planWorkflow(diamond, input, states({ ...done, join: { output: "12" } }))).toEqual({
      type: "completed",
      output: "12",
    });
    const separate = define(step("a", "x"), step("b", "y"));
    expect(
      planWorkflow(separate, input, states({ a: { output: "A" }, b: { output: "B" } })),
    ).toEqual({ type: "completed", output: "A\n\nB" });
  });

  it("fails with the step that failed, was cancelled, or has nothing to do", () => {
    const error = { code: "timeout", message: "Too slow" };
    expect(
      planWorkflow(diamond, input, states({ first: { status: "failed", error } })),
    ).toMatchObject({ error: { code: "step_failed", message: 'Step "first" failed: Too slow' } });
    expect(planWorkflow(diamond, input, states({ first: { status: "cancelled" } }))).toMatchObject({
      error: { code: "step_cancelled" },
    });
    const chain = define(step("a", "x"), step("b", "{{steps.a}}"));
    expect(planWorkflow(chain, input, states({ a: { output: " " } }))).toMatchObject({
      error: { code: "empty_prompt" },
    });
  });
});
