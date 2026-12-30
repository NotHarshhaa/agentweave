import type { AgentDefinition, AgentDefinitionInput, ToolPermission } from "@agentweave/agent-core";

/** What the editor holds. Numbers are text, so that a field can be empty while someone types. */
export interface AgentFormValues {
  id: string;
  name: string;
  description: string;
  provider: string;
  modelId: string;
  instructions: string;
  /** The chosen tools. "default" keeps the permission that the tool itself asks for. */
  tools: Record<string, ToolPermission | "default">;
  maxSteps: string;
  timeoutSeconds: string;
  temperature: string;
  maxOutputTokens: string;
}

export function emptyForm(provider: string, modelId: string): AgentFormValues {
  return {
    id: "",
    name: "",
    description: "",
    provider,
    modelId,
    instructions: "",
    tools: {},
    maxSteps: "10",
    timeoutSeconds: "60",
    temperature: "",
    maxOutputTokens: "",
  };
}

export function toForm(agent: AgentDefinition): AgentFormValues {
  const { settings } = agent.model;
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description ?? "",
    provider: agent.model.provider,
    modelId: agent.model.modelId,
    instructions: agent.instructions,
    tools: Object.fromEntries(
      agent.tools.map((name) => [name, agent.permissions?.[name] ?? "default"]),
    ),
    maxSteps: String(agent.execution.maxSteps),
    timeoutSeconds: String(agent.execution.timeoutMs / 1000),
    temperature: String(settings?.temperature ?? ""),
    maxOutputTokens: String(settings?.maxOutputTokens ?? ""),
  };
}

export function toDefinition(values: AgentFormValues): AgentDefinitionInput {
  const permissions = Object.fromEntries(
    Object.entries(values.tools).flatMap(([name, permission]) =>
      permission === "default" ? [] : [[name, permission] as const],
    ),
  );
  const settings = {
    ...(values.temperature.trim() && { temperature: Number(values.temperature) }),
    ...(values.maxOutputTokens.trim() && { maxOutputTokens: Number(values.maxOutputTokens) }),
  };
  return {
    id: values.id.trim(),
    name: values.name.trim(),
    ...(values.description.trim() && { description: values.description.trim() }),
    model: {
      provider: values.provider,
      modelId: values.modelId.trim(),
      ...(Object.keys(settings).length > 0 && { settings }),
    },
    instructions: values.instructions,
    tools: Object.keys(values.tools),
    ...(Object.keys(permissions).length > 0 && { permissions }),
    execution: {
      maxSteps: Number(values.maxSteps),
      timeoutMs: Math.round(Number(values.timeoutSeconds) * 1000),
    },
  };
}

/** Suggests an id for a name, such as "research-agent" for "Research Agent!". */
export function toSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replaceAll(/\p{Mark}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 100);
}
