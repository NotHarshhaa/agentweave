"use client";

import { CopyIcon, PanelRightIcon, RotateCcwIcon, SquareIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Notice, Working } from "@agentweave/ui/run/run-transcript";
import { LiveRun } from "@/components/live-run";
import { PageHeader } from "@/components/page";
import { TimeAgo } from "@/components/time-ago";
import { RunDetails } from "@agentweave/ui/run/run-details";
import { Button } from "@agentweave/ui/components/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@agentweave/ui/components/sheet";
import { formatCost } from "@agentweave/ui/run/format";
import { send } from "@/lib/client";
import { cancelRun, startRun } from "@/lib/run-actions";
import type { RunView } from "@agentweave/ui/run/run-view";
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
  const cost = useCost(record, run.status);
  const facts = [
    { label: "Cost", value: cost === null ? "No price set" : formatCost(cost) },
    {
      label: "Trace",
      value: (
        <Link href={`/runs/${record.id}/trace`} className="underline underline-offset-4">
          Show all steps
        </Link>
      ),
    },
  ];
  const details = (
    <RunDetails
      run={shown}
      agentName={agent?.name ?? record.agentId}
      agentVersion={record.agentVersion}
      started={<TimeAgo date={record.createdAt} />}
      id={record.id}
      facts={facts}
      now={now}
    />
  );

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
          <LiveRun
            prompt={record.input.prompt}
            run={shown}
            progress={
              loading ? (
                <Working text="Loading the run" />
              ) : run.status === "queued" ? (
                <Waiting />
              ) : undefined
            }
          >
            {connection !== "open" && (
              <Notice
                title="Reconnecting…"
                text="Live updates paused because the API cannot be reached. The run itself continues in the worker."
              />
            )}
          </LiveRun>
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

/** Events do not say what a run cost, so this asks again once it has ended. */
function useCost(record: Run, status: RunView["status"]): number | null {
  const [cost, setCost] = useState(record.cost);
  const ended = !isActive(status) && isActive(record.status);
  useEffect(() => {
    if (!ended) return;
    void send<Run>("GET", `/executions/${record.id}`).then(
      (run) => setCost(run.cost),
      () => {},
    );
  }, [ended, record.id]);
  return cost;
}

function Waiting() {
  const slow = useDelay(8000);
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

function useDelay(ms: number): boolean {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setPassed(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return passed;
}
