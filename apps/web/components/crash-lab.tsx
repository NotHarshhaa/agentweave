"use client";

import { Button } from "@agentweave/ui/components/button";
import { cn } from "@agentweave/ui/lib/utils";
import { CheckIcon, PlayIcon, RotateCcwIcon, SkullIcon } from "lucide-react";
import { useRef, useState } from "react";
import { advance, kill, newRun, otherWorker, steps } from "@/lib/crash-simulation";
import type { CrashRun, Worker } from "@/lib/crash-simulation";
import { useAutoplay } from "@/lib/use-autoplay";
import { useTicker } from "@/lib/use-ticker";

const COLUMNS = 6;
const ROWS = 8;
const DOTS = COLUMNS * ROWS;

function describe({ status, step, worker, crashes }: CrashRun): string {
  const saved = `${step} of ${steps.length} steps are saved`;
  if (status === "down") return `Worker ${worker} is gone. ${saved}.`;
  if (status === "done") {
    return crashes === 0
      ? "Finished. Try again, and kill a worker on the way."
      : `Finished, in spite of ${crashes} ${crashes === 1 ? "crash" : "crashes"}. No saved step ran twice.`;
  }
  return crashes === 0
    ? `Worker ${worker} is at work. ${saved}.`
    : `Worker ${worker} took over at "${steps[step]}". ${saved}.`;
}

/** A run whose worker visitors can kill, as often as they like. */
export function CrashLab() {
  const frame = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(newRun);
  const [playing, setPlaying] = useAutoplay();
  useTicker(frame, playing && run.status !== "done", (ms) =>
    setRun((before) => advance(before, ms)),
  );

  return (
    <div ref={frame} className="border">
      <div className="grid gap-px border-b bg-border sm:grid-cols-[1fr_1fr_auto]">
        {(["A", "B"] as const).map((worker) => (
          <WorkerTile key={worker} worker={worker} run={run} playing={playing} />
        ))}
        <div className="flex items-stretch bg-background">
          {run.status === "done" ? (
            <Button className="h-full min-h-16 w-full px-8" onClick={() => setRun(newRun)}>
              <RotateCcwIcon /> Run again
            </Button>
          ) : !playing ? (
            <Button className="h-full min-h-16 w-full px-8" onClick={() => setPlaying(true)}>
              <PlayIcon /> Start the run
            </Button>
          ) : (
            <Button
              className="h-full min-h-16 w-full px-8"
              disabled={run.status !== "running"}
              onClick={() => setRun(kill)}
            >
              <SkullIcon /> Kill worker {run.worker}
            </Button>
          )}
        </div>
      </div>
      <ol className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3 lg:grid-cols-6">
        {steps.map((label, index) => {
          const saved = index < run.step;
          const now = playing && index === run.step && run.status === "running";
          const lost = index === run.step && run.status === "down";
          const filled = saved ? DOTS : now ? Math.floor(run.progress * DOTS) : 0;
          return (
            <li key={label} className="flex flex-col gap-4 bg-background p-4">
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-medium">{label}</span>
                <span className="text-muted-foreground text-xs tabular-nums">0{index + 1}</span>
              </div>
              <svg
                viewBox={`0 0 ${COLUMNS} ${ROWS}`}
                aria-hidden="true"
                className="fill-foreground"
              >
                {Array.from({ length: DOTS }, (_, dot) => {
                  const on = dot < filled;
                  return (
                    <circle
                      key={dot}
                      cx={(dot % COLUMNS) + 0.5}
                      // From the bottom to the top.
                      cy={ROWS - Math.floor(dot / COLUMNS) - 0.5}
                      r={on ? 0.38 : 0.1}
                      className={cn(
                        "motion-safe:transition-[r] motion-safe:duration-300",
                        !on && "opacity-40",
                      )}
                    />
                  );
                })}
              </svg>
              <span
                className={cn(
                  "flex h-6 items-center gap-1.5 text-xs",
                  !saved && !lost && "text-muted-foreground",
                )}
              >
                {saved && <CheckIcon aria-hidden="true" className="size-3.5" />}
                {saved ? "Saved" : now ? "Running" : lost ? "Starts again" : "Waiting"}
              </span>
            </li>
          );
        })}
      </ol>
      <p role="status" className="border-t px-4 py-4 text-sm">
        {playing ? describe(run) : "Start the run, then kill the worker while it is busy."}
      </p>
    </div>
  );
}

function WorkerTile({ worker, run, playing }: { worker: Worker; run: CrashRun; playing: boolean }) {
  const current = run.worker === worker;
  const down = current && run.status === "down";
  const active = playing && current && run.status === "running";
  const next = run.status === "down" && otherWorker(run.worker) === worker;
  return (
    <div
      className={cn(
        "flex min-h-16 items-center justify-between gap-4 px-4 py-3",
        active ? "bg-primary text-primary-foreground" : "bg-background",
        down && "hatch text-foreground/25",
      )}
    >
      <span
        className={cn("font-medium", down && "bg-background px-2 text-foreground line-through")}
      >
        Worker {worker}
      </span>
      <span className={cn("text-xs", down && "bg-background px-2 text-foreground")}>
        {active ? "At work" : down ? "Killed" : next ? "Taking over…" : "Ready"}
      </span>
    </div>
  );
}
