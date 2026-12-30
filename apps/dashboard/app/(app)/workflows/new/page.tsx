import type { Metadata } from "next";
import { FailedPage } from "@/components/failed-page";
import { WorkflowEditor } from "@/components/workflow-editor";
import { getAgents } from "@/lib/api";

export const metadata: Metadata = { title: "New workflow" };

export default async function NewWorkflowPage() {
  const agents = await getAgents();
  if (!agents.ok) return <FailedPage title="New workflow" results={[agents]} />;
  return <WorkflowEditor workflow={null} agents={agents.data.agents} />;
}
