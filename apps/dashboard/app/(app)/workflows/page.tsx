import { PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { Button } from "@agentweave/ui/components/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@agentweave/ui/components/card";
import { getWorkflows } from "@/lib/api";

export const metadata: Metadata = { title: "Workflows" };

export default async function WorkflowsPage() {
  const result = await getWorkflows();
  return (
    <>
      <PageHeader title="Workflows">
        {result.ok && (
          <Button size="sm" asChild>
            <Link href="/workflows/new">
              <PlusIcon /> New workflow
            </Link>
          </Button>
        )}
      </PageHeader>
      <PageBody>
        {!result.ok && <Problem problem={result.problem} />}
        {result.ok && result.data.workflows.length === 0 && (
          <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground text-sm">
            A workflow lets several agents work together, one after the other or at the same time.
          </p>
        )}
        {result.ok && (
          <div className="grid gap-4 sm:grid-cols-2">
            {result.data.workflows.map(({ id, definition }) => (
              <Card
                key={id}
                className="relative transition-colors focus-within:border-ring hover:border-ring"
              >
                <CardHeader>
                  <CardTitle>
                    <Link
                      href={`/workflows/${id}`}
                      className="outline-none after:absolute after:inset-0"
                    >
                      {definition.name}
                    </Link>
                  </CardTitle>
                  <CardDescription>
                    {definition.description ?? definition.steps.map((step) => step.id).join(", ")}
                  </CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        )}
      </PageBody>
    </>
  );
}
