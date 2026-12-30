import { PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { Button } from "@agentweave/ui/components/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@agentweave/ui/components/card";
import { getDatasets } from "@/lib/api";

export const metadata: Metadata = { title: "Datasets" };

export default async function DatasetsPage() {
  const result = await getDatasets();
  if (!result.ok) return <FailedPage title="Datasets" results={[result]} />;
  const { datasets } = result.data;
  return (
    <>
      <PageHeader title="Datasets">
        <Button size="sm" asChild>
          <Link href="/datasets/new">
            <PlusIcon /> New dataset
          </Link>
        </Button>
      </PageHeader>
      <PageBody>
        {datasets.length === 0 && (
          <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground text-sm">
            A dataset holds questions, and what must be true of the answers. Test an agent with it
            before you publish a change, and see what got better or worse.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {datasets.map(({ id, name, description, caseCount }) => (
            <Card
              key={id}
              className="relative transition-colors focus-within:border-ring hover:border-ring"
            >
              <CardHeader>
                <CardTitle>
                  <Link
                    href={`/datasets/${id}`}
                    className="outline-none after:absolute after:inset-0"
                  >
                    {name}
                  </Link>
                </CardTitle>
                <CardDescription>
                  {description && `${description} · `}
                  {caseCount === 1 ? "1 case" : `${caseCount} cases`}
                </CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </PageBody>
    </>
  );
}
