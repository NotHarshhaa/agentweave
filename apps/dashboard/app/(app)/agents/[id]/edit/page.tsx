import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AgentEditor } from "@/components/agent-editor";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { toForm } from "@/lib/agent-form";
import { getDraft, getProviders, getTools, getVersions } from "@/lib/api";

export const metadata: Metadata = { title: "Edit agent" };

export default async function EditAgentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [agent, versions, providers, tools] = await Promise.all([
    getDraft(id),
    getVersions(id),
    getProviders(),
    getTools(),
  ]);
  if (!agent.ok || !versions.ok || !providers.ok || !tools.ok) {
    if (!agent.ok && agent.problem === "not_found") notFound();
    const failed = [agent, versions, providers, tools].find((result) => !result.ok);
    return (
      <>
        <PageHeader title="Edit agent" />
        <PageBody>{failed && !failed.ok && <Problem problem={failed.problem} />}</PageBody>
      </>
    );
  }
  return (
    <AgentEditor
      key={id}
      initial={toForm(agent.data.draft)}
      agent={agent.data}
      versions={versions.data.versions}
      tools={tools.data.tools}
      providers={providers.data.providers}
    />
  );
}
