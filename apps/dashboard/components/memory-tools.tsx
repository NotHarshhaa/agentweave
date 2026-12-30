"use client";

import type { MemoryMatch } from "@agentweave/agent-core";
import { PlusIcon, SearchIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { Field } from "@/components/field";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import { Textarea } from "@agentweave/ui/components/textarea";
import { send } from "@/lib/client";
import { useAction } from "@/lib/use-action";

const pathOf = (memoryId: string) => `/memories/${encodeURIComponent(memoryId)}`;

export function MemorySearch({ memoryId }: { memoryId: string }) {
  const { busy, act } = useAction();
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<MemoryMatch[] | null>(null);
  return (
    <section className="flex flex-col gap-3">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void act(async () => {
            const path = `${pathOf(memoryId)}/search`;
            setMatches((await send<{ matches: MemoryMatch[] }>("POST", path, { query })).matches);
          });
        }}
      >
        <Input
          aria-label="Search by meaning"
          placeholder="Search as an agent would, by meaning"
          value={query}
          onChange={({ target }) => setQuery(target.value)}
        />
        <Button type="submit" variant="outline" disabled={busy || !query.trim()}>
          <SearchIcon /> Search
        </Button>
      </form>
      {matches && (
        <ul aria-label="Results" className="flex flex-col gap-2">
          {matches.length === 0 && (
            <li className="text-muted-foreground text-sm">This memory is empty.</li>
          )}
          {matches.map(({ entryId, title, text, score }, index) => (
            <li key={`${entryId}-${index}`} className="rounded-lg border bg-muted/40 p-4 text-sm">
              <p className="flex justify-between gap-3">
                <span className="font-medium">{title}</span>
                <span className="shrink-0 text-muted-foreground text-xs">
                  {Math.round(score * 100)}% similar
                </span>
              </p>
              <p className="line-clamp-4 whitespace-pre-wrap break-words">{text}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function EntryForm({ memoryId }: { memoryId: string }) {
  const { busy, act } = useAction();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  return (
    <form
      className="flex flex-col gap-4 rounded-lg border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const path = `${pathOf(memoryId)}/entries`;
        void act(() => send("POST", path, { title, text })).then((saved) => {
          if (!saved) return;
          setTitle("");
          setText("");
        });
      }}
    >
      <Field label="Title" htmlFor="entry-title">
        <Input
          id="entry-title"
          required
          value={title}
          placeholder="Refunds"
          onChange={({ target }) => setTitle(target.value)}
        />
      </Field>
      <Field label="Text" htmlFor="entry-text">
        <Textarea
          id="entry-text"
          required
          value={text}
          className="max-h-80"
          placeholder="Refunds take 5 days. We pay them back to the same card."
          onChange={({ target }) => setText(target.value)}
        />
      </Field>
      <div>
        <Button type="submit" size="sm" disabled={busy || !title.trim() || !text.trim()}>
          <PlusIcon /> {busy ? "Adding…" : "Add text"}
        </Button>
      </div>
    </form>
  );
}

export function EntryDelete({
  memoryId,
  id,
  title,
}: {
  memoryId: string;
  id: string;
  title: string;
}) {
  const { busy, act } = useAction();
  return (
    <ConfirmButton
      label={
        <>
          <Trash2Icon /> <span className="sr-only sm:not-sr-only">Delete</span>
        </>
      }
      title={`Delete “${title}”?`}
      text="Agents can no longer find it."
      disabled={busy}
      onConfirm={() => act(() => send("DELETE", `${pathOf(memoryId)}/entries/${id}`))}
    />
  );
}

export function MemoryDelete({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const { busy, act } = useAction();
  return (
    <ConfirmButton
      label="Delete memory"
      title={`Delete ${name}?`}
      text="All of its texts are gone. Agents that use it cannot run until you change them."
      disabled={busy}
      onConfirm={() =>
        act(async () => {
          await send("DELETE", pathOf(id));
          router.push("/memories");
        })
      }
    />
  );
}
