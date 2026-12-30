import type { EvaluationCheck } from "@agentweave/agent-core";

export type CheckType = EvaluationCheck["type"];

export const checkLabels: Record<CheckType, string> = {
  contains: "Answer contains",
  not_contains: "Answer does not contain",
  equals: "Answer is exactly",
  calls_tool: "Calls the tool",
  avoids_tool: "Does not call the tool",
  judge: "A judge agrees that",
};

/** What the check looks for, whatever its type calls it. */
export function valueOf(check: EvaluationCheck): string {
  if ("value" in check) return check.value;
  return "tool" in check ? check.tool : check.criteria;
}

export function toCheck(type: CheckType, value: string): EvaluationCheck {
  switch (type) {
    case "judge":
      return { type, criteria: value };
    case "calls_tool":
    case "avoids_tool":
      return { type, tool: value };
    default:
      return { type, value };
  }
}
