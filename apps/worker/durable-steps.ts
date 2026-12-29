import type { DurableSteps } from "@agentweave/agent-runtime";

// The Workflow SDK bundles the workflow file separately from the server, so a module-level variable
// would exist twice. Both see this one.
const key = Symbol.for("@agentweave/worker/durable-steps");
const shared = globalThis as { [key]?: DurableSteps };

export function setDurableSteps(steps: DurableSteps): void {
  shared[key] = steps;
}

export function getDurableSteps(): DurableSteps {
  const steps = shared[key];
  if (!steps) throw new Error("The worker has not finished starting.");
  return steps;
}
