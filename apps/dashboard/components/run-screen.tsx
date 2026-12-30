"use client";

import {
  CopyIcon,
  PanelRightIcon,
  RotateCcwIcon,
  SquareIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "@/components/ai-elements/tool";
import { PageHeader } from "@/components/page";
import { RunDetails } from "@/components/run-details";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { cancelRun, startRun } from "@/lib/run-actions";
import type { RunView, StepView, ToolCallView } from "@/lib/run-view";
import { isActive } from "@/lib/types";
import type { Agent, Run } from "@/lib/types";
import { useRun } from "@/lib/use-run";

export function RunScreen({ record, agent }: { record: Run; agent: Agent | null }) {
  const router = useRouter();
  const { run, connection } = useRun(record.id);
  const [busy, setBusy] = useState(false);
  const active = isActive(run.status);
  // Until the first events arrive, the stored record says more than the empty view.
  const loading = run.lastSequence === 0 && record.status !== "queued";
  const shown: RunView = loading ? { ...run, status: record.status } : run;
  const now = useClock(active && !loading);

  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  const answer = run.steps.at(-1)?.text;
  const details = <RunDetails run={shown} record={record} agent={agent} now={now} />;

  return (
    <>
      <PageHeader title={record.input.prompt}>
        {!loading && active && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void act(() => cancelRun(record.id))}
          >
            <SquareIcon /> Stop
          </Button>
        )}
        {run.status === "completed" && answer && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void act(async () => {
                await navigator.clipboard.writeText(answer);
                toast.success("Answer copied");
              })
            }
          >
            <CopyIcon /> <span className="sr-only sm:not-sr-only">Copy answer</span>
          </Button>
        )}
        {!active && agent && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                router.push(`/runs/${await startRun(agent.id, record.input.prompt)}`);
              })
            }
          >
            <RotateCcwIcon /> <span className="sr-only sm:not-sr-only">Run again</span>
          </Button>
        )}
        <Sheet>
          <SheetTrigger asChild>
            <Button size="icon-sm" variant="ghost" className="lg:hidden" aria-label="Run details">
              <PanelRightIcon />
            </Button>
          </SheetTrigger>
          <SheetContent className="overflow-y-auto">
            <SheetHeader className="pb-0">
              <SheetTitle>Run details</SheetTitle>
              <SheetDescription className="sr-only">Status, usage and timeline</SheetDescription>
            </SheetHeader>
            {details}
          </SheetContent>
        </Sheet>
      </PageHeader>
      <div className="flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col">
          <Conversation>
            <ConversationContent className="mx-auto w-full max-w-3xl gap-6 px-4 py-8 md:px-6">
              <Message from="user">
                <MessageContent className="whitespace-pre-wrap break-words">
                  {record.input.prompt}
                </MessageContent>
              </Message>
              {run.steps.map((step) => (
                <Step key={step.step} step={step} streaming={active && !step.completedAt} />
              ))}
              <Progress run={shown} loading={loading} />
              {connection !== "open" && (
                <Notice
                  title="Reconnecting…"
                  text="Live updates paused because the API cannot be reached. The run itself continues in the worker."
                />
              )}
              {run.status === "failed" && (
                <Notice
                  title="The run failed"
                  text={run.error ?? "No reason was recorded."}
                  failed
                />
              )}
              {run.status === "cancelled" && (
                <Notice title="The run was cancelled" text={run.cancelReason ?? ""} />
              )}
            </ConversationContent>
            <ConversationScrollButton aria-label="Scroll to the end" />
          </Conversation>
        </main>
        <aside
          aria-label="Run details"
          className="hidden w-72 shrink-0 overflow-y-auto border-l lg:block"
        >
          {details}
        </aside>
      </div>
    </>
  );
}

function Step({ step, streaming }: { step: StepView; streaming: boolean }) {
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
          <ToolCall key={tool.id} tool={tool} />
        ))}
      </MessageContent>
    </Message>
  );
}

const toolStates = {
  running: "input-available",
  completed: "output-available",
  failed: "output-error",
  interrupted: "output-error",
} as const satisfies Record<ToolCallView["status"], string>;

function ToolCall({ tool }: { tool: ToolCallView }) {
  const error =
    tool.status === "interrupted" ? "The run ended before this tool returned." : tool.error;
  return (
    <Tool className="mb-0" defaultOpen={false}>
      <ToolHeader
        type="dynamic-tool"
        toolName={tool.name}
        title={tool.status === "interrupted" ? `${tool.name} (interrupted)` : tool.name}
        state={toolStates[tool.status]}
      />
      <ToolContent>
        <ToolInput input={tool.input} />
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

function Progress({ run, loading }: { run: RunView; loading: boolean }) {
  const waiting = !loading && run.status === "queued";
  const slow = useDelay(waiting, 8000);
  if (loading) return <Working text="Loading the run" />;
  if (waiting) {
    return (
      <>
        <Working text="Waiting for a worker" />
        {slow && (
          <Notice
            title="No worker has picked this up yet"
            text="Check that `pnpm worker` is running. The run starts as soon as a worker is free."
          />
        )}
      </>
    );
  }
  if (run.status !== "running") return null;
  const step = run.steps.at(-1);
  if (step?.text && !step.completedAt) return null;
  const tool = step?.tools.find(({ status }) => status === "running");
  return <Working text={tool ? `Running ${tool.name}` : "Thinking"} />;
}

function Working({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2 text-muted-foreground text-sm">
      <Spinner /> {text}…
    </p>
  );
}

function Notice({ title, text, failed }: { title: string; text: string; failed?: boolean }) {
  return (
    <Alert variant={failed ? "destructive" : "default"}>
      <TriangleAlertIcon />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="break-words">{text}</AlertDescription>
    </Alert>
  );
}

/** The current time while a run is active. Null at first, so that server and browser agree. */
function useClock(ticking: boolean): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!ticking) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
}

function useDelay(waiting: boolean, ms: number): boolean {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setPassed(true), ms);
    return () => {
      clearTimeout(timer);
      setPassed(false);
    };
  }, [waiting, ms]);
  return passed;
}
