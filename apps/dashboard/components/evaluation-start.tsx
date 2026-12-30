"use client";

import { PlayIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@agentweave/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@agentweave/ui/components/select";
import { send } from "@/lib/client";
import { useAction } from "@/lib/use-action";

interface EvaluationStartProps {
  datasetId: string;
  /** What can be tested: published agents, and drafts. */
  targets: { agentId: string; draft: boolean; label: string }[];
}

export function EvaluationStart({ datasetId, targets }: EvaluationStartProps) {
  const router = useRouter();
  const { busy, act } = useAction();
  const [chosen, setChosen] = useState("0");
  const target = targets[Number(chosen)];
  if (!target) {
    return <p className="text-muted-foreground text-sm">There is no agent to test yet.</p>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Select value={chosen} onValueChange={setChosen}>
        <SelectTrigger aria-label="Agent to test" className="min-w-0 flex-1 sm:max-w-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {targets.map(({ label }, index) => (
            <SelectItem key={label} value={String(index)}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        disabled={busy}
        onClick={() =>
          void act(async () => {
            const { agentId, draft } = target;
            const path = `/datasets/${encodeURIComponent(datasetId)}/runs`;
            const { runId } = await send<{ runId: string }>("POST", path, { agentId, draft });
            router.push(`/evaluation-runs/${runId}`);
          })
        }
      >
        <PlayIcon /> Test agent
      </Button>
    </div>
  );
}
