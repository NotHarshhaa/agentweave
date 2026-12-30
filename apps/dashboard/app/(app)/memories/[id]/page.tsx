import type { Metadata } from "next";
import Link from "next/link";
import { FailedPage } from "@/components/failed-page";
import { EntryDelete, EntryForm, MemoryDelete, MemorySearch } from "@/components/memory-tools";
import { PageBody, PageHeader } from "@/components/page";
import { TimeAgo } from "@/components/time-ago";
import { getMemory } from "@/lib/api";

export const metadata: Metadata = { title: "Memory" };

export default async function MemoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const memory = await getMemory(id);
  if (!memory.ok) return <FailedPage title="Memory" results={[memory]} />;
  const { name, description, embedding, entries, entryCount } = memory.data;
  return (
    <>
      <PageHeader title={name} />
      <PageBody>
        <div className="flex flex-col gap-1">
          <h2 className="font-semibold text-2xl tracking-tight">{name}</h2>
          <p className="text-muted-foreground">{description}</p>
          <p className="break-all text-muted-foreground text-xs">
            Tools <Code>{`memory__${id}__search`}</Code> and <Code>{`memory__${id}__save`}</Code> ·
            embedded with {embedding.provider} {embedding.modelId}
          </p>
        </div>
        <MemorySearch memoryId={id} />
        <EntryForm memoryId={id} />
        <section className="flex flex-col gap-3">
          <h2 className="font-medium text-sm">
            {entryCount > entries.length
              ? `The latest ${entries.length} of ${entryCount}`
              : "Texts"}
          </h2>
          {entries.length === 0 && (
            <p className="text-muted-foreground text-sm">Nothing is in this memory yet.</p>
          )}
          <ul className="flex flex-col gap-2">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-start gap-3 rounded-lg border p-4 text-sm">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="break-words font-medium">{entry.title}</span>
                  <p className="line-clamp-3 whitespace-pre-wrap break-words">{entry.text}</p>
                  <p className="text-muted-foreground text-xs">
                    {entry.executionId ? (
                      <Link
                        href={`/runs/${entry.executionId}`}
                        className="underline underline-offset-4"
                      >
                        {entry.createdBy}
                      </Link>
                    ) : (
                      entry.createdBy
                    )}{" "}
                    · <TimeAgo date={entry.createdAt} />
                  </p>
                </div>
                <EntryDelete memoryId={id} id={entry.id} title={entry.title} />
              </li>
            ))}
          </ul>
        </section>
        <div>
          <MemoryDelete id={id} name={name} />
        </div>
      </PageBody>
    </>
  );
}

function Code({ children }: { children: string }) {
  return <code className="rounded bg-muted px-1 py-0.5 font-mono">{children}</code>;
}
