import { z } from "zod";
import { defineTool } from "../tool.js";

export const calculatorTool = defineTool({
  name: "calculator",
  description:
    "Evaluates an arithmetic expression exactly as written. Supports + - * / % ^, parentheses and decimals. Use it for any calculation.",
  inputSchema: z.object({
    expression: z.string().min(1).max(500).describe('For example "(1299 * 12) / 365"'),
  }),
  onInterrupted: "retry",
  execute: ({ expression }) => ({ result: evaluate(expression) }),
});

/** Evaluates arithmetic with a recursive descent parser. It never runs the input as code. */
export function evaluate(expression: string): number {
  const tokens = expression.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+|\S/gi) ?? [];
  let position = 0;

  const accept = (...operators: string[]): string | undefined => {
    const token = tokens[position];
    if (token === undefined || !operators.includes(token)) return undefined;
    position++;
    return token;
  };

  const sum = (): number => {
    let value = product();
    for (let operator; (operator = accept("+", "-"));) {
      const right = product();
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  };

  const product = (): number => {
    let value = unary();
    for (let operator; (operator = accept("*", "/", "%"));) {
      const right = unary();
      if (operator !== "*" && right === 0) throw new Error("Cannot divide by zero.");
      value = operator === "*" ? value * right : operator === "/" ? value / right : value % right;
    }
    return value;
  };

  // Binds looser than ^, so -2^2 is -(2^2).
  const unary = (): number => {
    const sign = accept("+", "-");
    if (!sign) return power();
    return sign === "-" ? -unary() : unary();
  };

  // Right-associative, and the exponent may be signed: 2^3^2 is 2^(3^2), and 2^-1 is 0.5.
  const power = (): number => {
    const base = primary();
    return accept("^") ? base ** unary() : base;
  };

  const primary = (): number => {
    if (accept("(")) {
      const value = sum();
      if (!accept(")")) throw unexpected();
      return value;
    }
    const token = tokens[position];
    if (token === undefined || !/^[\d.]*\d/.test(token)) throw unexpected();
    position++;
    return Number(token);
  };

  const unexpected = () => {
    const token = tokens[position];
    return new Error(
      token === undefined ? "The expression is incomplete." : `Unexpected "${token}".`,
    );
  };

  const result = sum();
  if (position < tokens.length) throw unexpected();
  if (!Number.isFinite(result)) throw new Error("The result is not a finite number.");
  return result;
}
