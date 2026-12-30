import type { Metadata } from "next";
import { AgentEditor } from "@/components/agent-editor";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { emptyForm } from "@/lib/agent-form";
import { getAgents, getProviders, getTools } from "@/lib/api";

export const metadata: Metadata = { title: "New agent" };

export default async function NewAgentPage() {
  const [providers, tools, agents] = await Promise.all([getProviders(), getTools(), getAgents()]);
  const failed = [providers, tools, agents].find((result) => !result.ok);
  if (!providers.ok || !tools.ok || !agents.ok) {
    return (
      <>
        <PageHeader title="New agent" />
        <PageBody>{failed && !failed.ok && <Problem problem={failed.problem} />}</PageBody>
      </>
    );
  }
  // The first agent's model is known to work here.
  const model = agents.data.agents[0]?.model;
  return (
    <AgentEditor
      initial={emptyForm(
        model?.provider ?? providers.data.providers[0] ?? "",
        model?.modelId ?? "",
      )}
      agent={null}
      versions={[]}
      tools={tools.data.tools}
      providers={providers.data.providers}
    />
  );
}
