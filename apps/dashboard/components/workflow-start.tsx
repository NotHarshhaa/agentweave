"use client";

import { PlayIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@agentweave/ui/components/button";
import { Textarea } from "@agentweave/ui/components/textarea";
import { send } from "@/lib/client";
import { useAction } from "@/lib/use-action";

export function WorkflowStart({ id }: { id: string }) {
  const router = useRouter();
  const { busy, act } = useAction();
  const [prompt, setPrompt] = useState("");
  return (
    <form
      className="flex flex-col items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void act(async () => {
          const path = `/workflows/${encodeURIComponent(id)}/runs`;
          const { runId } = await send<{ runId: string }>("POST", path, { input: { prompt } });
          router.push(`/workflow-runs/${runId}`);
        });
      }}
    >
      <Textarea
        aria-label="Input"
        placeholder="What should the workflow work on?"
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
      />
      <Button type="submit" size="sm" disabled={busy || !prompt.trim()}>
        <PlayIcon /> Run workflow
      </Button>
    </form>
  );
}
