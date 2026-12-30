import "server-only";
import type { EvaluationComparison } from "@agentweave/agent-core";
import { redirect } from "next/navigation";
import { getSessionToken } from "./session";
import type {
  Agent,
  AgentVersion,
  ApiKey,
  Approval,
  Conversation,
  ConversationSummary,
  Dataset,
  DatasetSummary,
  EvaluationRun,
  EvaluationRunSummary,
  Invite,
  ManagedAgent,
  McpServer,
  Me,
  Memory,
  MemoryDetails,
  Run,
  RunSummary,
  ToolSummary,
  User,
  Workflow,
  WorkflowRun,
} from "./types";

const BASE_URL = (process.env.AGENTWEAVE_API_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");

/** Why the API could not answer, so that pages can say how to fix it. */
export type ApiProblem = "unreachable" | "forbidden" | "not_found" | "failed";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; problem: ApiProblem };

/** Calls the HTTP API for the user who is signed in. */
export async function callApi(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = await getSessionToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  return fetch(`${BASE_URL}/api/v1${path}`, { cache: "no-store", ...init, headers });
}

async function get<T>(path: string): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await callApi(path, { signal: AbortSignal.timeout(10_000) });
  } catch {
    return { ok: false, problem: "unreachable" };
  }
  if (response.status === 401) redirect("/sign-in");
  if (response.status === 403) return { ok: false, problem: "forbidden" };
  if (response.status === 404) return { ok: false, problem: "not_found" };
  if (!response.ok) return { ok: false, problem: "failed" };
  return { ok: true, data: (await response.json()) as T };
}

export const getMe = () => get<Me>("/me");

export const getUsers = () => get<{ users: User[] }>("/users");

export const getInvites = () => get<{ invites: Invite[] }>("/invites");

export const getApiKeys = () => get<{ keys: ApiKey[] }>("/api-keys");

export const getAgents = () => get<{ agents: Agent[] }>("/agents");

export const getAgent = (id: string) => get<Agent>(`/agents/${encodeURIComponent(id)}`);

export const getDraft = (id: string) =>
  get<ManagedAgent>(`/agents/${encodeURIComponent(id)}/draft`);

export const getVersions = (id: string) =>
  get<{ versions: AgentVersion[] }>(`/agents/${encodeURIComponent(id)}/versions`);

export const getProviders = () =>
  get<{ providers: string[]; embeddingProviders: string[] }>("/providers");

export const getRun = (id: string) => get<Run>(`/executions/${encodeURIComponent(id)}`);

export const getPendingApprovals = () =>
  get<{ approvals: Approval[] }>("/approvals?status=pending&limit=100");

export const getTools = () => get<{ tools: ToolSummary[] }>("/tools");

export const getMcpServers = () => get<{ servers: McpServer[] }>("/mcp-servers");

export const getWorkflows = () => get<{ workflows: Workflow[] }>("/workflows");

export const getWorkflow = (id: string) => get<Workflow>(`/workflows/${encodeURIComponent(id)}`);

export const getWorkflowRuns = (workflowId: string) =>
  get<{ runs: WorkflowRun[] }>(
    `/workflow-runs?${new URLSearchParams({ workflowId, limit: "20" })}`,
  );

export const getWorkflowRun = (id: string) =>
  get<WorkflowRun>(`/workflow-runs/${encodeURIComponent(id)}`);

export const getConversations = () =>
  get<{ conversations: ConversationSummary[] }>("/conversations?limit=100");

export const getConversation = (id: string) =>
  get<Conversation>(`/conversations/${encodeURIComponent(id)}`);

export const getMemories = () => get<{ memories: Memory[] }>("/memories");

export const getMemory = (id: string) => get<MemoryDetails>(`/memories/${encodeURIComponent(id)}`);

export const getDatasets = () => get<{ datasets: DatasetSummary[] }>("/datasets");

export const getDataset = (id: string) => get<Dataset>(`/datasets/${encodeURIComponent(id)}`);

export const getEvaluationRuns = (datasetId: string) =>
  get<{ runs: EvaluationRunSummary[] }>(
    `/evaluation-runs?${new URLSearchParams({ datasetId, limit: "20" })}`,
  );

export const getEvaluationRun = (id: string) =>
  get<EvaluationRun>(`/evaluation-runs/${encodeURIComponent(id)}`);

export const getComparison = (id: string) =>
  get<{ comparison: EvaluationComparison | null }>(
    `/evaluation-runs/${encodeURIComponent(id)}/comparison`,
  );

/** Leaves out the runs of evaluations, which would hide the others. */
export function getRuns(filter: { agentId?: string; status?: string; limit?: number } = {}) {
  const query = new URLSearchParams({ unattended: "false" });
  for (const [name, value] of Object.entries(filter)) {
    if (value !== undefined) query.set(name, String(value));
  }
  return get<{ executions: RunSummary[] }>(`/executions?${query}`);
}
