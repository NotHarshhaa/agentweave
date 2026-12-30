"use client";

import type { ReactNode } from "react";
import { ApprovalButtons } from "@/components/approval-buttons";
import { RunTranscript } from "@agentweave/ui/run/run-transcript";
import type { RunView } from "@agentweave/ui/run/run-view";

interface LiveRunProps {
  prompt: string;
  run: RunView;
  before?: ReactNode;
  progress?: ReactNode;
  children?: ReactNode;
}

/** A run's transcript, in which tool calls that wait for approval can be decided. */
export function LiveRun(props: LiveRunProps) {
  return (
    <RunTranscript
      {...props}
      renderApproval={({ approval, name }) =>
        approval && <ApprovalButtons key={approval.id} approvalId={approval.id} toolName={name} />
      }
    />
  );
}
