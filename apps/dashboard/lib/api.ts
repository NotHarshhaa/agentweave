import "server-only";
import type { EvaluationComparison } from "@agentweave/agent-core";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getChosenProject, getSessionToken } from "./session";
import type {
  Agent,
  AgentVersion,
  ApiKey,
  Approval,
  AuditEvent,
  Budget,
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
  Organization,
  Prices,
  Run,
  RunSummary,
  ToolSummary,
  Trace,
  Usage,
  User,
  Workflow,
  WorkflowRun,
} from "./types";

const BASE_URL = (process.env.AGENTWEAVE_API_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");

/** Why the API could not answer, so that pages can say how to fix it. */
export type ApiProblem = "unreachable" | "forbidden" | "not_found" | "no_project" | "failed";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; problem: ApiProblem };

/** Calls the HTTP API for the user who is signed in, in the project that they have chosen. */
export async function callApi(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = await getSessionToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  // These say who the user is, or do not depend on a project.
  if (token && !/^\/(auth|me)(\/|$)/.test(path)) {
    const project = (await getCurrentProject())?.id;
    if (project) headers.set("x-agentweave-project", project);
  }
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
  if (response.status === 404) {
    const answer = (await response.json().catch(() => null)) as {
      error?: { code?: string };
    } | null;
    const missing = answer?.error?.code === "project_not_found";
    return { ok: false, problem: missing ? "no_project" : "not_found" };
  }
  if (!response.ok) return { ok: false, problem: "failed" };
  return { ok: true, data: (await response.json()) as T };
}

/** Asked for only once while a page is made. */
export const getMe = cache(() => get<Me>("/me"));

/** The chosen project, or the first one that the user can use, with its organization. */
export const getCurrentProject = cache(async () => {
  const [me, chosen] = await Promise.all([getMe(), getChosenProject()]);
  if (!me.ok) return null;
  const projects = me.data.organizations.flatMap(({ projects: own, ...organization }) =>
    own.map((project) => ({ ...project, organization })),
  );
  return projects.find(({ id }) => id === chosen) ?? projects[0] ?? null;
});

export const getOrganization = (id: string) =>
  get<Organization>(`/organizations/${encodeURIComponent(id)}`);

export const getBudgets = (organizationId: string) =>
  get<{ budgets: Budget[] }>(`/organizations/${encodeURIComponent(organizationId)}/budgets`);

/** Of the current project, or of a whole organization. */
export const getUsage = (days: number, organizationId?: string) =>
  get<Usage>(
    `${organizationId ? `/organizations/${encodeURIComponent(organizationId)}` : ""}/usage?days=${days}`,
  );

export const getPrices = () => get<Prices>("/prices");

export const getAuditEvents = (query: URLSearchParams) =>
  get<{ events: AuditEvent[] }>(`/audit-events?${query}`);

export const getTrace = (runId: string) =>
  get<Trace>(`/executions/${encodeURIComponent(runId)}/trace`);

export const getUsers = () => get<{ users: User[] }>("/users");

export const getInvites = (organizationId?: string) =>
  get<{ invites: Invite[] }>(
    `/invites${organizationId ? `?${new URLSearchParams({ organizationId })}` : ""}`,
  );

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
