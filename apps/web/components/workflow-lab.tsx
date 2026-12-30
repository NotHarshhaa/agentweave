"use client";

import { Button } from "@agentweave/ui/components/button";
import { cn } from "@agentweave/ui/lib/utils";
import { CheckIcon, PlayIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useAutoplay } from "@/lib/use-autoplay";
import { useTicker } from "@/lib/use-ticker";
import { patterns, schedule, statusAt, TRAVEL_MS } from "@/lib/workflow-patterns";
import type { Decision, Pattern, PatternNode } from "@/lib/workflow-patterns";

const WIDTH = 190;
const HEIGHT = 76;
/** Between the dots of a line. */
const GAP = 13;

/** Ways in which agents work together, to choose from and to take part in. */
export function WorkflowLab() {
  const [selected, setSelected] = useState(0);
  const pattern = patterns[selected]!;
  return (
    <div className="border">
      <div
        role="group"
        aria-label="Ways to work together"
        className="grid gap-px border-b bg-border sm:grid-cols-3"
      >
        {patterns.map(({ id, label }, index) => (
          <button
            key={id}
            type="button"
            aria-pressed={index === selected}
            onClick={() => setSelected(index)}
            className={cn(
              "h-14 cursor-pointer px-4 text-left font-medium text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              index === selected
                ? "bg-primary text-primary-foreground"
                : "bg-background hover:bg-accent",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <Stage key={pattern.id} pattern={pattern} />
    </div>
  );
}

function Stage({ pattern }: { pattern: Pattern }) {
  const frame = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useAutoplay();
  const [decision, setDecision] = useState<Decision | null>(null);
  const times = schedule(pattern, decision);
  const done = pattern.nodes.every(({ id }) => now >= times.get(id)!.end);
  const waiting = pattern.nodes.some(
    ({ id, person }) => person && statusAt(times.get(id)!, now) === "active",
  );
  // Nothing moves while a person decides, just like in a real run.
  useTicker(frame, playing && !done && !waiting, (ms) => setNow((before) => before + ms));
  const decide = (approved: boolean) => setDecision({ approved, at: now });

  return (
    <div ref={frame}>
      <div className="dots overflow-x-auto">
        <svg
          viewBox="0 0 1000 320"
          role="img"
          aria-label={`${pattern.label}: ${pattern.nodes.map(({ label }) => label).join(", ")}`}
          className="w-full min-w-[44rem]"
        >
          {pattern.nodes.flatMap((node) =>
            node.after.map((id) => {
              const from = pattern.nodes.find((other) => other.id === id)!;
              const progress = (now - times.get(id)!.end) / TRAVEL_MS;
              return (
                <DottedLine key={`${id}-${node.id}`} from={from} to={node} progress={progress} />
              );
            }),
          )}
          {pattern.nodes.map((node) => {
            const status = statusAt(times.get(node.id)!, now);
            const role =
              node.person && decision ? (decision.approved ? "Approved" : "Rejected") : node.role;
            return (
              <g
                key={node.id}
                transform={`translate(${node.x - WIDTH / 2} ${node.y - HEIGHT / 2})`}
              >
                <rect
                  width={WIDTH}
                  height={HEIGHT}
                  strokeWidth={1.5}
                  className={cn(
                    "transition-colors",
                    status === "active"
                      ? "fill-primary stroke-primary"
                      : status === "done"
                        ? "fill-background stroke-foreground"
                        : "fill-background stroke-input",
                  )}
                />
                <g className={status === "active" ? "fill-primary-foreground" : "fill-foreground"}>
                  <text x={18} y={33} className="font-medium text-[17px]">
                    {node.label}
                  </text>
                  <text x={18} y={55} className="text-[13px] opacity-70">
                    {role}
                  </text>
                  {status === "active" && <Busy />}
                  {status === "done" && (
                    <path
                      d="M160 24l5 5 9-10"
                      fill="none"
                      strokeWidth={2}
                      className="stroke-foreground"
                    />
                  )}
                </g>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="flex min-h-20 flex-wrap items-center justify-between gap-4 border-t p-4">
        <p role="status" className="max-w-xl text-sm">
          {waiting
            ? "The agent wants to call send_refund. It cannot go on without you."
            : decision && !decision.approved
              ? "You said no. The tool does not run, and the agent is told so."
              : decision
                ? "You said yes. The tool runs, and the agent goes on."
                : pattern.text}
        </p>
        {waiting ? (
          <div className="flex gap-2">
            <Button onClick={() => decide(true)}>
              <CheckIcon /> Approve
            </Button>
            <Button variant="outline" onClick={() => decide(false)}>
              <XIcon /> Reject
            </Button>
          </div>
        ) : !playing ? (
          <Button onClick={() => setPlaying(true)}>
            <PlayIcon /> Play
          </Button>
        ) : (
          <Button
            variant="outline"
            disabled={!done}
            onClick={() => {
              setNow(0);
              setDecision(null);
            }}
          >
            <RotateCcwIcon /> Play again
          </Button>
        )}
      </div>
    </div>
  );
}

/** Three dots that light up in turn. */
function Busy() {
  return [0, 1, 2].map((dot) => (
    <circle
      key={dot}
      cx={152 + dot * 10}
      cy={24}
      r={3}
      className="motion-safe:animate-pulse"
      style={{ animationDelay: `${dot * 200}ms` }}
    />
  ));
}

/** Dots along a curve from one box to the next. An answer lights them up as it passes. */
function DottedLine({
  from,
  to,
  progress,
}: {
  from: PatternNode;
  to: PatternNode;
  progress: number;
}) {
  const start = { x: from.x + WIDTH / 2 + 10, y: from.y };
  const end = { x: to.x - WIDTH / 2 - 10, y: to.y };
  const count = Math.max(2, Math.round(Math.hypot(end.x - start.x, end.y - start.y) / GAP));
  return (
    <g className="fill-foreground">
      {Array.from({ length: count + 1 }, (_, index) => {
        const at = index / count;
        const bend = at * at * (3 - 2 * at);
        const passed = at <= progress;
        const near = progress < 1.2 ? Math.max(0, 1 - Math.abs(progress - at) * 6) : 0;
        return (
          <circle
            key={index}
            cx={start.x + (end.x - start.x) * at}
            cy={start.y + (end.y - start.y) * bend}
            r={(passed ? 2.6 : 1.8) + near * 3}
            opacity={passed || near > 0 ? 1 : 0.35}
          />
        );
      })}
    </g>
  );
}
