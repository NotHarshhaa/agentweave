import { describe, expect, it } from "vitest";
import { evaluate } from "../src/tools/calculator.js";

describe("evaluate", () => {
  it.each([
    ["1 + 2 * 3", 7],
    ["(1 + 2) * 3", 9],
    ["10 - 4 - 3", 3],
    ["100 / 10 / 2", 5],
    ["17 % 5", 2],
    ["2 ^ 3 ^ 2", 512],
    ["-2 ^ 2", -4],
    ["2 ^ -1", 0.5],
    ["2 - -3", 5],
    [".5 + 1.25", 1.75],
    ["1.5e3 + 1", 1501],
  ])("%s = %d", (expression, expected) => {
    expect(evaluate(expression)).toBe(expected);
  });

  it.each([
    ["1 / 0", "divide by zero"],
    ["5 % 0", "divide by zero"],
    ["10 ^ 1000", "not a finite number"],
    ["(-1) ^ 0.5", "not a finite number"],
    ["1 +", "incomplete"],
    ["(1 + 2", "incomplete"],
    ["1 2", 'Unexpected "2"'],
    ["1.2.3", "Unexpected"],
    ["", "incomplete"],
    ["process.exit(1)", 'Unexpected "p"'],
  ])("rejects %j", (expression, message) => {
    expect(() => evaluate(expression)).toThrow(message);
  });
});
