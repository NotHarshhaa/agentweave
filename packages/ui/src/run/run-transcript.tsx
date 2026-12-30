"use client";

import { TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@agentweave/ui/components/ai-elements/conversation";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@agentweave/ui/components/ai-elements/message";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "@agentweave/ui/components/ai-elements/tool";
import { Alert, AlertDescription, AlertTitle } from "@agentweave/ui/components/alert";
import { Spinner } from "@agentweave/ui/components/spinner";
import type { RunView, StepView, ToolCallView } from "./run-view";

interface RunTranscriptProps {
  prompt: string;
  run: RunView;
  /** What was said earlier in the conversation. */
  before?: ReactNode;
  /** Replaces the usual progress message, for example while the run is still loading. */
  progress?: ReactNode;
  children?: ReactNode;
  /** Shows a tool call that waits for approval, with the means to decide. */
  renderApproval?: (tool: ToolCallView) => ReactNode;
}

/** The prompt, then everything the agent has written and every tool it has called. */
export function RunTranscript({
  prompt,
  run,
  before,
  progress,
  children,
  renderApproval,
}: RunTranscriptProps) {
  const active = ["queued", "running", "waiting"].includes(run.status);
  return (
    <Conversation>
      <ConversationContent className="mx-auto w-full max-w-3xl gap-6 px-4 py-8 md:px-6">
        {before}
        <Message from="user">
          <MessageContent className="whitespace-pre-wrap break-words">{prompt}</MessageContent>
        </Message>
        {run.steps.map((step) => (
          <Step
            key={step.step}
            step={step}
            streaming={active && !step.completedAt}
            renderApproval={renderApproval}
          />
        ))}
        {progress ?? <Progress run={run} />}
        {children}
        {run.status === "failed" && (
          <Notice title="The run failed" text={run.error ?? "No reason was recorded."} failed />
        )}
        {run.status === "cancelled" && (
          <Notice title="The run was cancelled" text={run.cancelReason ?? ""} />
        )}
      </ConversationContent>
      <ConversationScrollButton aria-label="Scroll to the end" />
    </Conversation>
  );
}

function Step({
  step,
  streaming,
  renderApproval,
}: {
  step: StepView;
  streaming: boolean;
  renderApproval: RunTranscriptProps["renderApproval"];
}) {
  if (!step.text && step.tools.length === 0) return null;
  return (
    <Message from="assistant" className="max-w-full">
      <MessageContent className="w-full">
        {step.attempt > 1 && (
          <p className="text-muted-foreground text-xs">
            Restarted after an interruption (attempt {step.attempt})
          </p>
        )}
        {step.text && <MessageResponse isAnimating={streaming}>{step.text}</MessageResponse>}
        {step.tools.map((tool) => (
          <div key={tool.id} className="flex flex-col gap-2">
            <ToolCall tool={tool} />
            {tool.status === "waiting" && renderApproval?.(tool)}
          </div>
        ))}
      </MessageContent>
    </Message>
  );
}

const toolStates = {
  waiting: "approval-requested",
  running: "input-available",
  completed: "output-available",
  failed: "output-error",
  interrupted: "output-error",
} as const satisfies Record<ToolCallView["status"], string>;

function ToolCall({ tool }: { tool: ToolCallView }) {
  const error =
    tool.status === "interrupted" ? "The run ended before this tool returned." : tool.error;
  return (
    <Tool className="mb-0" defaultOpen={tool.status === "waiting"}>
      <ToolHeader
        // Long names must not push the status out of narrow places.
        className="text-left [&>div>span:first-of-type]:break-all [&>div]:min-w-0 [&>div]:flex-wrap"
        type="dynamic-tool"
        toolName={tool.name}
        title={tool.status === "interrupted" ? `${tool.name} (interrupted)` : tool.name}
        state={toolStates[tool.status]}
      />
      <ToolContent>
        <ToolInput input={tool.input} />
        {tool.approval?.approved !== undefined && (
          <p className="px-4 text-muted-foreground text-xs">
            {tool.approval.approved ? "Approved" : "Rejected"}
            {tool.approval.decidedBy && ` by ${tool.approval.decidedBy}`}
          </p>
        )}
        <ToolOutput
          // The component hides falsy results such as 0, so primitives are passed as text.
          output={typeof tool.output === "object" ? tool.output : toText(tool.output)}
          errorText={error}
        />
      </ToolContent>
    </Tool>
  );
}

const toText = (value: unknown) => (value === undefined ? undefined : JSON.stringify(value));

function Progress({ run }: { run: RunView }) {
  if (run.status !== "running") return null;
  const step = run.steps.at(-1);
  if (step?.text && !step.completedAt) return null;
  const tool = step?.tools.find(({ status }) => status === "running");
  return <Working text={tool ? `Running ${tool.name}` : "Thinking"} />;
}

export function Working({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2 text-muted-foreground text-sm">
      <Spinner /> {text}…
    </p>
  );
}

export function Notice({ title, text, failed }: { title: string; text: string; failed?: boolean }) {
  return (
    <Alert variant={failed ? "destructive" : "default"}>
      <TriangleAlertIcon />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="break-words">{text}</AlertDescription>
    </Alert>
  );
}
