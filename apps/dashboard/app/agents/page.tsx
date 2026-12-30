import type { Metadata } from "next";
import Link from "next/link";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { Badge } from "@agentweave/ui/components/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@agentweave/ui/components/card";
import { getAgents } from "@/lib/api";

export const metadata: Metadata = { title: "Agents" };

export default async function AgentsPage() {
  const agents = await getAgents();
  return (
    <>
      <PageHeader title="Agents" />
      <PageBody>
        {agents.ok ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {agents.data.agents.map((agent) => (
                <Card
                  key={agent.id}
                  className="relative transition-colors focus-within:border-ring hover:border-ring"
                >
                  <CardHeader>
                    <CardTitle>
                      <Link
                        href={`/agents/${agent.id}`}
                        className="outline-none after:absolute after:inset-0"
                      >
                        {agent.name}
                      </Link>
                    </CardTitle>
                    <CardDescription>{agent.description ?? agent.id}</CardDescription>
                  </CardHeader>
                  <CardContent className="mt-auto flex flex-wrap gap-2">
                    <Badge variant="secondary" className="font-mono font-normal">
                      {agent.model.modelId}
                    </Badge>
                    <Badge variant="outline" className="font-normal">
                      {agent.tools.length} {agent.tools.length === 1 ? "tool" : "tools"}
                    </Badge>
                  </CardContent>
                </Card>
              ))}
            </div>
            <p className="text-muted-foreground text-sm">
              Agents are defined in code. Add yours in{" "}
              <code className="font-mono text-foreground">packages/registries/src/index.ts</code>,
              then restart the API and the worker.
            </p>
          </>
        ) : (
          <Problem problem={agents.problem} />
        )}
      </PageBody>
    </>
  );
}
