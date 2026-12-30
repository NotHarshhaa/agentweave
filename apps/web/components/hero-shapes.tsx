"use client";

import { cn } from "@agentweave/ui/lib/utils";
import { useEffect, useState } from "react";
import { DotCanvas } from "@/components/dot-canvas";
import { shapes } from "@/lib/dot-shapes";

const EVERY = 5000;

/** What an agent is made of, drawn in dots. Goes through the parts until somebody picks one. */
export function HeroShapes() {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (picked || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setIndex((now) => (now + 1) % shapes.length), EVERY);
    return () => clearInterval(timer);
  }, [picked]);
  const { draw, text } = shapes[index]!;

  return (
    <div className="flex min-w-0 flex-col border-t lg:border-t-0 lg:border-l">
      <div className="h-80 sm:h-96 lg:h-auto lg:min-h-[30rem] lg:flex-1">
        <DotCanvas shape={draw} />
      </div>
      <p className="px-4 py-3 text-muted-foreground text-sm">{text}</p>
      <div
        role="group"
        aria-label="Parts of an agent"
        className="grid grid-cols-5 gap-px border-t bg-border"
      >
        {shapes.map(({ id, label }, other) => (
          <button
            key={id}
            type="button"
            aria-pressed={other === index}
            onClick={() => {
              setIndex(other);
              setPicked(true);
            }}
            className={cn(
              "h-12 cursor-pointer bg-background text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:text-sm",
              other === index ? "bg-primary text-primary-foreground" : "hover:bg-accent",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
