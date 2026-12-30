import { send } from "./client";

const idPath = encodeURIComponent;

/** Starts an agent from the browser and returns the new run's id. */
export async function startRun(agentId: string, prompt: string): Promise<string> {
  const body = { input: { prompt }, metadata: { source: "dashboard" } };
  const path = `/agents/${idPath(agentId)}/executions`;
  return (await send<{ executionId: string }>("POST", path, body)).executionId;
}

export async function cancelRun(id: string): Promise<void> {
  await send("POST", `/executions/${idPath(id)}/cancel`);
}

/** Approves or rejects a tool call that waits for a person. */
export async function decide(approvalId: string, approved: boolean, reason = ""): Promise<void> {
  await send("POST", `/approvals/${idPath(approvalId)}/decision`, {
    approved,
    ...(reason.trim() && { reason }),
  });
}
