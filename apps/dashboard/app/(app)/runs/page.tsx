import type { Metadata } from "next";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { RunFilters } from "@/components/run-filters";
import { namesById, RunsTable } from "@/components/runs-table";
import { getAgents, getRuns } from "@/lib/api";
import { runStatuses } from "@/lib/types";

export const metadata: Metadata = { title: "Runs" };

const LIMIT = 100;

type Query = Record<string, string | string[] | undefined>;

export default async function RunsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { status: rawStatus, agent } = await searchParams;
  const status = runStatuses.find((known) => known === rawStatus);
  const [agents, runs] = await Promise.all([
    getAgents(),
    getRuns({
      limit: LIMIT,
      ...(status && { status }),
      ...(typeof agent === "string" && { agentId: agent }),
    }),
  ]);
  const list = agents.ok ? agents.data.agents : [];
  return (
    <>
      <PageHeader title="Runs" />
      <PageBody>
        {runs.ok ? (
          <div className="flex flex-col gap-4">
            <RunFilters agents={list.map(({ id, name }) => ({ id, name }))} />
            <RunsTable
              runs={runs.data.executions}
              agentNames={namesById(list)}
              empty={status || agent ? "No runs match these filters." : "No runs yet."}
            />
            {runs.data.executions.length === LIMIT && (
              <p className="text-muted-foreground text-sm">Showing the latest {LIMIT} runs.</p>
            )}
          </div>
        ) : (
          <Problem problem={runs.problem} />
        )}
      </PageBody>
    </>
  );
}
