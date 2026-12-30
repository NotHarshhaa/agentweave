import { PencilIcon, WrenchIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Composer } from "@/components/composer";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { namesById, RunsTable } from "@/components/runs-table";
import { Button } from "@agentweave/ui/components/button";
import { getAgent, getRuns } from "@/lib/api";

export const metadata: Metadata = { title: "Agent" };

export default async function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [agent, runs] = await Promise.all([getAgent(id), getRuns({ agentId: id, limit: 20 })]);
  if (!agent.ok) {
    if (agent.problem === "not_found") notFound();
    return (
      <>
        <PageHeader title="Agent" />
        <PageBody>
          <Problem problem={agent.problem} />
        </PageBody>
      </>
    );
  }
  const { name, description, model, tools, limits, source, published } = agent.data;
  const facts = [
    ["Provider", model.provider],
    ["Model", model.modelId],
    ["Step limit", String(limits.maxSteps)],
    ["Time limit", `${limits.timeoutMs / 1000} s`],
  ];
  return (
    <>
      <PageHeader title={name}>
        {source === "managed" && (
          <Button size="sm" variant="outline" asChild>
            <Link href={`/agents/${encodeURIComponent(id)}/edit`}>
              <PencilIcon /> Edit
            </Link>
          </Button>
        )}
      </PageHeader>
      <PageBody>
        <div className="flex flex-col gap-1">
          <h2 className="font-semibold text-2xl tracking-tight">{name}</h2>
          {description && <p className="text-muted-foreground">{description}</p>}
        </div>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-4">
          {facts.map(([label, value]) => (
            <div key={label} className="flex min-w-0 flex-col gap-1 bg-background p-4">
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="truncate font-medium text-sm" title={value}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
        {published ? (
          <Composer agents={[{ id, name }]} />
        ) : (
          <p className="rounded-lg border border-dashed p-6 text-muted-foreground text-sm">
            This agent is a draft. Edit it to try it out and publish it.
          </p>
        )}
        <section className="flex flex-col gap-3">
          <h2 className="font-medium text-sm">Tools</h2>
          {tools.length === 0 && (
            <p className="text-muted-foreground text-sm">This agent has no tools.</p>
          )}
          <ul className="grid gap-3 sm:grid-cols-2">
            {tools.map((tool) => (
              <li key={tool.name} className="flex gap-3 rounded-lg border p-4">
                <WrenchIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium font-mono text-sm">{tool.name}</span>
                  <span className="text-muted-foreground text-sm">
                    {tool.available ? tool.description : "No longer available."}
                  </span>
                  {tool.available && tool.permission !== "allow" && (
                    <span className="text-xs">
                      {tool.permission === "ask" ? "Needs approval" : "Not allowed"}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section className="flex flex-col gap-3">
          <h2 className="font-medium text-sm">Recent runs</h2>
          {runs.ok ? (
            <RunsTable runs={runs.data.executions} agentNames={namesById([agent.data])} />
          ) : (
            <Problem problem={runs.problem} />
          )}
        </section>
      </PageBody>
    </>
  );
}
