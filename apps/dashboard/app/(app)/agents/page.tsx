import { ArrowUpRightIcon, BotIcon, PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { Badge } from "@agentweave/ui/components/badge";
import { Button } from "@agentweave/ui/components/button";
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
      <PageHeader title="Agents">
        {agents.ok && (
          <Button size="sm" asChild>
            <Link href="/agents/new">
              <PlusIcon /> New agent
            </Link>
          </Button>
        )}
      </PageHeader>
      <PageBody>
        {agents.ok ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {agents.data.agents.map((agent) => (
                <Card
                  key={agent.id}
                  className="group relative transition-colors focus-within:border-ring hover:border-ring"
                >
                  <div className="flex items-start justify-between px-6">
                    <span className="flex size-12 items-center justify-center bg-primary text-primary-foreground">
                      <BotIcon className="size-5" />
                    </span>
                    <ArrowUpRightIcon className="size-5 text-muted-foreground group-hover:text-foreground" />
                  </div>
                  <CardHeader>
                    <CardTitle className="font-medium text-2xl tracking-tight">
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
                    {!agent.published && <Badge variant="outline">Not published</Badge>}
                  </CardContent>
                </Card>
              ))}
            </div>
            <p className="text-muted-foreground text-sm">
              Agents can also be defined in code, in{" "}
              <code className="font-mono text-foreground">packages/registries/src/index.ts</code>.
              Those cannot be edited here.
            </p>
          </>
        ) : (
          <Problem problem={agents.problem} />
        )}
      </PageBody>
    </>
  );
}
