"use client";

import { CheckIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@agentweave/ui/components/button";
import { Input } from "@agentweave/ui/components/input";
import { decide } from "@/lib/run-actions";
import { useAction } from "@/lib/use-action";

export function ApprovalButtons({
  approvalId,
  toolName,
}: {
  approvalId: string;
  toolName: string;
}) {
  const { busy, act } = useAction();
  const [reason, setReason] = useState("");
  // Until the page hears about the decision, the buttons must not offer it again.
  const [decided, setDecided] = useState(false);
  const send = (approved: boolean) =>
    void act(() => decide(approvalId, approved, approved ? "" : reason)).then(setDecided);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" disabled={busy || decided} onClick={() => send(true)}>
        <CheckIcon /> Approve
      </Button>
      <Button size="sm" variant="outline" disabled={busy || decided} onClick={() => send(false)}>
        <XIcon /> Reject
      </Button>
      <Input
        value={reason}
        disabled={busy || decided}
        maxLength={2000}
        onChange={(event) => setReason(event.target.value)}
        placeholder="Reason for rejecting (optional)"
        aria-label={`Reason for rejecting ${toolName}`}
        className="h-8 min-w-48 flex-1"
      />
    </div>
  );
}
