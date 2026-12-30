import type { Metadata } from "next";
import { FailedPage } from "@/components/failed-page";
import { WorkflowEditor } from "@/components/workflow-editor";
import { getAgents, getWorkflow } from "@/lib/api";

export const metadata: Metadata = { title: "Edit workflow" };

export default async function EditWorkflowPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [workflow, agents] = await Promise.all([getWorkflow(id), getAgents()]);
  if (!workflow.ok || !agents.ok) {
    return <FailedPage title="Edit workflow" results={[workflow, agents]} />;
  }
  return <WorkflowEditor workflow={workflow.data.definition} agents={agents.data.agents} />;
}
