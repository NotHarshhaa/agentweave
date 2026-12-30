import "server-only";
import type { Agent, Run, RunSummary } from "./types";

const BASE_URL = (process.env.AGENTWEAVE_API_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");

/** Why the API could not answer, so that pages can say how to fix it. */
export type ApiProblem = "no_key" | "bad_key" | "unreachable" | "not_found" | "failed";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; problem: ApiProblem };

/** Calls the HTTP API with the dashboard's key, which never reaches the browser. */
export function callApi(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${process.env.AGENTWEAVE_API_KEY ?? ""}`);
  return fetch(`${BASE_URL}/api/v1${path}`, { cache: "no-store", ...init, headers });
}

async function get<T>(path: string): Promise<ApiResult<T>> {
  if (!process.env.AGENTWEAVE_API_KEY) return { ok: false, problem: "no_key" };
  let response: Response;
  try {
    response = await callApi(path, { signal: AbortSignal.timeout(10_000) });
  } catch {
    return { ok: false, problem: "unreachable" };
  }
  if (response.status === 401) return { ok: false, problem: "bad_key" };
  if (response.status === 404) return { ok: false, problem: "not_found" };
  if (!response.ok) return { ok: false, problem: "failed" };
  return { ok: true, data: (await response.json()) as T };
}

export const getAgents = () => get<{ agents: Agent[] }>("/agents");

export const getAgent = (id: string) => get<Agent>(`/agents/${encodeURIComponent(id)}`);

export const getRun = (id: string) => get<Run>(`/executions/${encodeURIComponent(id)}`);

export function getRuns(filter: { agentId?: string; status?: string; limit?: number } = {}) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filter)) {
    if (value !== undefined) query.set(name, String(value));
  }
  return get<{ executions: RunSummary[] }>(`/executions?${query}`);
}
