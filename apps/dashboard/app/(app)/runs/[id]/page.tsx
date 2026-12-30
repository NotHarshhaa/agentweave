import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { RunScreen } from "@/components/run-screen";
import { getAgent, getRun } from "@/lib/api";

export const metadata: Metadata = { title: "Run" };

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const run = await getRun(id);
  if (!run.ok) {
    if (run.problem === "not_found") notFound();
    return (
      <>
        <PageHeader title="Run" />
        <PageBody>
          <Problem problem={run.problem} />
        </PageBody>
      </>
    );
  }
  // An agent that has since been removed can still have runs.
  const agent = await getAgent(run.data.agentId);
  return <RunScreen key={id} record={run.data} agent={agent.ok ? agent.data : null} />;
}
