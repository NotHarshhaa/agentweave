/** Starts an agent from the browser and returns the new run's id. */
export async function startRun(agentId: string, prompt: string): Promise<string> {
  const response = await fetch(`/api/agents/${encodeURIComponent(agentId)}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input: { prompt }, metadata: { source: "dashboard" } }),
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  return ((await response.json()) as { executionId: string }).executionId;
}

export async function cancelRun(id: string): Promise<void> {
  const response = await fetch(`/api/runs/${encodeURIComponent(id)}/cancel`, { method: "POST" });
  if (!response.ok) throw new Error(await errorMessage(response));
}

async function errorMessage(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message ?? "Something went wrong.";
}
