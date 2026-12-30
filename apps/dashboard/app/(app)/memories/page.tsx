import type { Metadata } from "next";
import Link from "next/link";
import { FailedPage } from "@/components/failed-page";
import { MemoryForm } from "@/components/memory-form";
import { PageBody, PageHeader } from "@/components/page";
import { Card, CardDescription, CardHeader, CardTitle } from "@agentweave/ui/components/card";
import { getMemories, getProviders } from "@/lib/api";

export const metadata: Metadata = { title: "Memories" };

export default async function MemoriesPage() {
  const [memories, providers] = await Promise.all([getMemories(), getProviders()]);
  if (!memories.ok || !providers.ok) {
    return <FailedPage title="Memories" results={[memories, providers]} />;
  }
  return (
    <>
      <PageHeader title="Memories" />
      <PageBody>
        <p className="max-w-prose text-muted-foreground text-sm">
          A memory holds texts that agents find by meaning, not only by word. Each one gives you two
          tools for your agents: one to search it, and one to add to it, which needs approval unless
          the agent says otherwise.
        </p>
        <MemoryForm providers={providers.data.embeddingProviders} />
        <div className="grid gap-4 sm:grid-cols-2">
          {memories.data.memories.map(({ id, name, description, entryCount }) => (
            <Card
              key={id}
              className="relative transition-colors focus-within:border-ring hover:border-ring"
            >
              <CardHeader>
                <CardTitle>
                  <Link
                    href={`/memories/${id}`}
                    className="outline-none after:absolute after:inset-0"
                  >
                    {name}
                  </Link>
                </CardTitle>
                <CardDescription>
                  {description} · {entryCount === 1 ? "1 text" : `${entryCount} texts`}
                </CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </PageBody>
    </>
  );
}
