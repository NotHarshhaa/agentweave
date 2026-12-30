"use client";

import { FlaskConicalIcon, PlayIcon, SquareIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { LiveRun } from "@/components/live-run";
import { PromptForm } from "@/components/prompt-form";
import { Button } from "@agentweave/ui/components/button";
import { cancelRun } from "@/lib/run-actions";
import { isActive } from "@/lib/types";
import { useAction } from "@/lib/use-action";
import { useRun } from "@/lib/use-run";

interface PlaygroundProps {
  /** Saves the draft and runs it. Returns the run's id. */
  start: (prompt: string) => Promise<string>;
}

/** Tries out an agent beside its editor. */
export function Playground({ start }: PlaygroundProps) {
  const { busy, act } = useAction();
  const [current, setCurrent] = useState<{ id: string; prompt: string } | null>(null);

  return (
    <section
      aria-label="Playground"
      className="flex h-[32rem] min-w-0 flex-col overflow-hidden rounded-lg border lg:sticky lg:top-0 lg:h-[calc(100svh-8rem)]"
    >
      <h2 className="flex items-center gap-2 border-b px-4 py-3 font-medium text-sm">
        <FlaskConicalIcon className="size-4" /> Playground
      </h2>
      <div className="flex min-h-0 flex-1 flex-col">
        {current ? (
          <PlaygroundRun key={current.id} {...current} />
        ) : (
          <p className="m-auto max-w-xs p-6 text-center text-muted-foreground text-sm">
            Try the agent as it is in the editor. Others keep using the published version.
          </p>
        )}
      </div>
      <PromptForm
        label="Test prompt"
        placeholder="What should the agent do?"
        button={
          <>
            <PlayIcon /> Run
          </>
        }
        disabled={busy}
        // Keeps the prompt, to try it again after a change to the agent.
        onSubmit={(prompt) =>
          act(async () => setCurrent({ id: await start(prompt), prompt })).then(() => false)
        }
      />
    </section>
  );
}

function PlaygroundRun({ id, prompt }: { id: string; prompt: string }) {
  const { run } = useRun(id);
  const { busy, act } = useAction();
  return (
    <>
      <LiveRun prompt={prompt} run={run} />
      <div className="flex items-center justify-between px-4 py-2 text-xs">
        <Link href={`/runs/${id}`} className="text-muted-foreground underline underline-offset-4">
          Open this run
        </Link>
        {isActive(run.status) && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void act(() => cancelRun(id))}
          >
            <SquareIcon /> Stop
          </Button>
        )}
      </div>
    </>
  );
}
