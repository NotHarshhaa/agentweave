"use client";

import { SquareIcon } from "lucide-react";
import { Button } from "@agentweave/ui/components/button";
import { send } from "@/lib/client";
import { useAction } from "@/lib/use-action";

export function WorkflowCancel({ runId }: { runId: string }) {
  const { busy, act } = useAction();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={() => void act(() => send("POST", `/workflow-runs/${runId}/cancel`))}
    >
      <SquareIcon /> Stop
    </Button>
  );
}
