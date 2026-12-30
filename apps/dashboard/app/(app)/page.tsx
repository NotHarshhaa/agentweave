import Link from "next/link";
import { Composer } from "@/components/composer";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { namesById, RunsTable } from "@/components/runs-table";
import { getAgents, getRuns } from "@/lib/api";

const suggestions = [
  "What is 17.5% of 2340?",
  "Split a bill of 184.60 between 7 people",
  "What can you help me with?",
];

export default async function HomePage() {
  const [agents, runs] = await Promise.all([getAgents(), getRuns({ limit: 5 })]);
  return (
    <>
      <PageHeader title="New run" />
      <PageBody>
        {agents.ok ? (
          <section className="flex w-full flex-col gap-8 pt-4 md:pt-10">
            <div className="flex flex-col gap-5">
              <h2 className="display-title">Run an agent</h2>
              <p className="text-lg text-muted-foreground">
                Give it a task, then watch every step and tool call live.
              </p>
            </div>
            <Composer
              agents={agents.data.agents
                .filter(({ published }) => published)
                .map(({ id, name }) => ({ id, name }))}
              suggestions={suggestions}
            />
          </section>
        ) : (
          <Problem problem={agents.problem} />
        )}
        {agents.ok && runs.ok && runs.data.executions.length > 0 && (
          <section className="flex flex-col gap-3 pt-4">
            <div className="flex items-center justify-between">
              <h2 className="section-title">Recent runs</h2>
              <Link href="/runs" className="text-muted-foreground text-sm hover:text-foreground">
                View all
              </Link>
            </div>
            <RunsTable runs={runs.data.executions} agentNames={namesById(agents.data.agents)} />
          </section>
        )}
      </PageBody>
    </>
  );
}
