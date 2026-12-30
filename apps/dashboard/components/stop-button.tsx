"use client";

import { SquareIcon } from "lucide-react";
import { Button } from "@agentweave/ui/components/button";
import { send } from "@/lib/client";
import { useAction } from "@/lib/use-action";

/** Stops a workflow or an evaluation. `path` is its address in the API. */
export function StopButton({ path }: { path: string }) {
  const { busy, act } = useAction();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={() => void act(() => send("POST", `${path}/cancel`))}
    >
      <SquareIcon /> Stop
    </Button>
  );
}
