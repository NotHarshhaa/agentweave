import { z } from "zod";
import { agentDefinitionSchema } from "./agent.js";
import type { AgentDefinition } from "./agent.js";
import type { ExecutionError, ExecutionInput, ExecutionStatus } from "./execution.js";

const slug = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const placeholder = /\{\{\s*(?:(input)|steps\.([a-z0-9-]+))\s*\}\}/g;

export const workflowStepSchema = z.strictObject({
  id: z.string().max(50).regex(slug, 'Step ids are lowercase slugs, such as "research"'),
  /** Id of the agent that does this step. */
  agent: agentDefinitionSchema.shape.id,
  /**
   * What the agent is asked to do. `{{input}}` stands for the workflow's input, and `{{steps.id}}`
   * for the answer of another step, which then runs first.
   */
  prompt: z.string().min(1).max(50_000),
  /** Steps that must finish first although the prompt does not use their answers. */
  after: z.array(z.string()).default([]),
});

export const workflowDefinitionSchema = z
  .strictObject({
    id: z.string().max(100).regex(slug, 'Workflow ids are lowercase slugs, such as "write-report"'),
    name: z.string().trim().min(1).max(200),
    description: z.string().max(2000).optional(),
    /** Steps that do not depend on each other run at the same time. */
    steps: z.array(workflowStepSchema).min(1).max(20),
  })
  .superRefine(({ steps }, context) => {
    const report = (message: string) =>
      context.addIssue({ code: "custom", path: ["steps"], message });
    const ids = new Set(steps.map(({ id }) => id));
    if (ids.size < steps.length) return report("Step ids must be unique");
    for (const step of steps) {
      for (const id of dependenciesOf(step)) {
        if (!ids.has(id)) report(`Step "${step.id}" refers to "${id}", which does not exist`);
      }
    }
    if (stepLevels(steps) === null) report("Steps cannot wait for each other in a circle");
  });

export type WorkflowStep = z.output<typeof workflowStepSchema>;
export type WorkflowDefinition = z.output<typeof workflowDefinitionSchema>;
export type WorkflowDefinitionInput = z.input<typeof workflowDefinitionSchema>;

export interface WorkflowRecord {
  id: string;
  definition: WorkflowDefinition;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export const workflowRunStatuses = ["running", "completed", "failed", "cancelled"] as const;
export type WorkflowRunStatus = (typeof workflowRunStatuses)[number];

export interface WorkflowRunStepRecord {
  id: string;
  agentId: string;
  /** Null until the step starts. */
  executionId: string | null;
  /** The status of its execution. "pending" steps have none, and "skipped" ones never will. */
  status: ExecutionStatus | "pending" | "skipped";
  output: string | null;
  error: ExecutionError | null;
}

export interface WorkflowRunRecord {
  id: string;
  /** As it was when the run started. */
  definition: WorkflowDefinition;
  input: ExecutionInput;
  status: WorkflowRunStatus;
  output: string | null;
  error: ExecutionError | null;
  startedBy: string;
  createdAt: Date;
  completedAt: Date | null;
  /** In the order of the definition. */
  steps: WorkflowRunStepRecord[];
}

/** What the agent of each step was when the run started, by step id. */
export type WorkflowAgents = Record<string, { agent: AgentDefinition; agentVersion?: number }>;

/** Ids of the steps that must be complete before this one starts. */
export function dependenciesOf({
  prompt,
  after,
}: Pick<WorkflowStep, "prompt" | "after">): string[] {
  const used = [...prompt.matchAll(placeholder)].flatMap(([, , step]) => step ?? []);
  return [...new Set([...after, ...used])];
}

/**
 * Groups steps by how many others must come before them, so each group can run at the same time.
 * Returns null if some steps wait for each other.
 */
export function stepLevels<T extends Pick<WorkflowStep, "id" | "prompt" | "after">>(
  steps: readonly T[],
): T[][] | null {
  const ids = new Set(steps.map(({ id }) => id));
  const done = new Set<string>();
  const levels: T[][] = [];
  let left = [...steps];
  while (left.length > 0) {
    const ready = left.filter((step) =>
      dependenciesOf(step).every((id) => done.has(id) || !ids.has(id)),
    );
    if (ready.length === 0) return null;
    for (const { id } of ready) done.add(id);
    left = left.filter(({ id }) => !done.has(id));
    levels.push(ready);
  }
  return levels;
}

export type WorkflowPlan =
  | { type: "continue"; start: { stepId: string; prompt: string }[] }
  | { type: "completed"; output: string }
  | { type: "failed"; error: ExecutionError };

/** Decides what a running workflow does next, from what its steps have done so far. */
export function planWorkflow(
  { steps }: WorkflowDefinition,
  input: ExecutionInput,
  states: ReadonlyMap<string, Pick<WorkflowRunStepRecord, "status" | "output" | "error">>,
): WorkflowPlan {
  const statusOf = (id: string) => states.get(id)?.status ?? "pending";
  const outputOf = (id: string) => states.get(id)?.output ?? "";

  for (const { id } of steps) {
    const status = statusOf(id);
    if (status !== "failed" && status !== "cancelled") continue;
    const reason = states.get(id)?.error?.message;
    return failure(
      status === "failed" ? "step_failed" : "step_cancelled",
      `Step "${id}" ${status === "failed" ? "failed" : "was cancelled"}${reason ? `: ${reason}` : "."}`,
    );
  }

  if (steps.every(({ id }) => statusOf(id) === "completed")) {
    // The answers that no other step has used up.
    const used = new Set(steps.flatMap(dependenciesOf));
    const last = steps.filter(({ id }) => !used.has(id));
    return { type: "completed", output: last.map(({ id }) => outputOf(id)).join("\n\n") };
  }

  const ready = steps.filter(
    (step) =>
      statusOf(step.id) === "pending" &&
      dependenciesOf(step).every((id) => statusOf(id) === "completed"),
  );
  const start = ready.map((step) => ({
    stepId: step.id,
    // All at once, so that placeholders inside an answer stay as they are.
    prompt: step.prompt.replaceAll(
      placeholder,
      (_match, isInput: string | undefined, id: string) => (isInput ? input.prompt : outputOf(id)),
    ),
  }));
  const empty = start.find(({ prompt }) => !prompt.trim());
  if (empty) {
    return failure(
      "empty_prompt",
      `Step "${empty.stepId}" has nothing to do: its prompt is empty.`,
    );
  }
  return { type: "continue", start };
}

const failure = (code: string, message: string): WorkflowPlan => ({
  type: "failed",
  error: { code, message },
});
