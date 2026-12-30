import type { DurableSteps, WorkflowRuntime } from "@agentweave/agent-runtime";

export interface WorkerServices {
  steps: DurableSteps;
  workflows: WorkflowRuntime;
}

// The Workflow SDK bundles the workflow file separately from the server, so a module-level variable
// would exist twice. Both see this one.
const key = Symbol.for("@agentweave/worker/services");
const shared = globalThis as { [key]?: WorkerServices };

export function setWorkerServices(services: WorkerServices): void {
  shared[key] = services;
}

export function getWorkerServices(): WorkerServices {
  const services = shared[key];
  if (!services) throw new Error("The worker has not finished starting.");
  return services;
}
