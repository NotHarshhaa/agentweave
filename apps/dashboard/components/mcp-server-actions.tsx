"use client";

import { RefreshCwIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { ConfirmButton } from "@/components/confirm-button";
import { Button } from "@agentweave/ui/components/button";
import { send } from "@/lib/client";
import { useAction } from "@/lib/use-action";

export function McpServerActions({ id, name }: { id: string; name: string }) {
  const { busy, act } = useAction();
  const path = `/mcp-servers/${encodeURIComponent(id)}`;
  return (
    <div className="flex gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() =>
          void act(() => send("POST", `${path}/sync`)).then((ok) => ok && toast.success("Updated"))
        }
      >
        <RefreshCwIcon /> Update tools
      </Button>
      <ConfirmButton
        label={
          <>
            <Trash2Icon /> Remove
          </>
        }
        title={`Remove ${name}?`}
        text="Agents that use its tools cannot run until you add it again or change them."
        disabled={busy}
        onConfirm={() => act(() => send("DELETE", path))}
      />
    </div>
  );
}
