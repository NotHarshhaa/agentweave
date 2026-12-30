"use client";

import { cn } from "@agentweave/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import { useRef, useState } from "react";
import { DotCanvas } from "@/components/dot-canvas";
import { capabilities } from "@/lib/capabilities";
import { useAutoplay } from "@/lib/use-autoplay";
import { useTicker } from "@/lib/use-ticker";

const STOP_MS = 5000;

/** Goes through the core capabilities until somebody picks one. */
export function CapabilityExplorer() {
  const frame = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useAutoplay();
  const elapsed = useRef(0);
  useTicker(frame, playing, (ms) => {
    elapsed.current += ms;
    if (elapsed.current < STOP_MS) return;
    elapsed.current = 0;
    setIndex((now) => (now + 1) % capabilities.length);
  });

  return (
    <div ref={frame} className="grid border lg:grid-cols-[2fr_3fr]">
      <ol className="grid grid-cols-2 gap-px bg-border lg:grid-cols-1">
        {capabilities.map(({ id, label, built, planned }, other) => (
          <li key={id} className="flex">
            <button
              type="button"
              aria-pressed={other === index}
              onClick={() => {
                setPlaying(false);
                setIndex(other);
              }}
              className={cn(
                "flex min-h-16 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset lg:gap-5 lg:px-6",
                other === index
                  ? "bg-primary text-primary-foreground"
                  : "bg-background hover:bg-accent",
              )}
            >
              <span className="w-5 text-xs tabular-nums opacity-60">
                {String(other + 1).padStart(2, "0")}
              </span>
              <span className="flex-1 text-sm leading-tight tracking-tight lg:text-lg">
                {label}
              </span>
              <Meter built={built.length} planned={planned.length} />
            </button>
          </li>
        ))}
      </ol>
      <div className="flex min-w-0 flex-col border-t lg:border-t-0 lg:border-l">
        <div className="h-72 border-b lg:h-auto lg:min-h-72 lg:flex-1">
          <DotCanvas shape={capabilities[index]!.shape} />
        </div>
        {/* All of them take the same place, so the page does not move when another one is shown. */}
        <div className="grid">
          {capabilities.map(({ id, label, text, built, planned }, other) => (
            <div
              key={id}
              className={cn(
                "col-start-1 row-start-1 flex flex-col gap-6 p-6 md:p-8",
                other !== index && "invisible",
              )}
            >
              <div className="flex flex-col gap-2">
                <h3 className="text-3xl tracking-tight">{label}</h3>
                <p className="text-muted-foreground">{text}</p>
              </div>
              <ul className="grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
                {built.map((item) => (
                  <li key={item} className="flex items-center gap-3">
                    <CheckIcon aria-hidden="true" className="size-4 shrink-0" />
                    {item}
                  </li>
                ))}
                {planned.map((item) => (
                  <li key={item} className="flex items-center gap-3 text-muted-foreground">
                    <span
                      aria-hidden="true"
                      className="mx-1 size-2 shrink-0 border border-foreground"
                    />
                    {item}
                    <span className="border px-1.5 text-xs">Planned</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A dot for each item: large ones are built, small ones planned. */
function Meter({ built, planned }: { built: number; planned: number }) {
  const total = built + planned;
  return (
    <>
      <span className="sr-only">
        {built} of {total} built
      </span>
      <svg
        viewBox={`0 0 ${total * 8} 8`}
        aria-hidden="true"
        className="hidden h-2 fill-current sm:block"
      >
        {Array.from({ length: total }, (_, dot) => (
          <circle key={dot} cx={dot * 8 + 4} cy={4} r={dot < built ? 3 : 1.2} />
        ))}
      </svg>
    </>
  );
}
