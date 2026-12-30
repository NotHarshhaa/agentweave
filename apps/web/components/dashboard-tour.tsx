"use client";

import { cn } from "@agentweave/ui/lib/utils";
import { ArrowLeftIcon, ArrowRightIcon, MaximizeIcon, PauseIcon, PlayIcon } from "lucide-react";
import { useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import {
  SCREENSHOT_HEIGHT,
  SCREENSHOT_WIDTH,
  screenshotGroups,
  screenshotPath,
  screenshots,
} from "@/lib/screenshots";
import { useAutoplay } from "@/lib/use-autoplay";
import { useTicker } from "@/lib/use-ticker";

const STOP_MS = 3500;
/** How far a finger or the mouse has to pull, in pixels. */
const SWIPE = 50;

const control =
  "flex min-h-14 w-12 shrink-0 cursor-pointer items-center justify-center border-l outline-none transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:w-14 [&_svg]:size-4";

const wrap = (index: number) => (index + screenshots.length) % screenshots.length;

interface Place {
  /** Where on the endless strip. */
  slot: number;
  /** Which screenshot is there. */
  index: number;
}

/** Screenshots of the dashboard that flow past, until somebody picks one. */
export function DashboardTour() {
  const stage = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const elapsed = useRef(0);
  const held = useRef(false);
  const pulledFrom = useRef<number | null>(null);
  const pulled = useRef(false);
  const [playing, setPlaying] = useAutoplay();
  const [pull, setPull] = useState(0);
  const [{ now, before }, setPlaces] = useState<{ now: Place; before: Place }>({
    now: { slot: 0, index: 0 },
    before: { slot: -1, index: screenshots.length - 1 },
  });
  const { label, text } = screenshots[now.index]!;

  /** Whatever comes next slides in from the side, however far away it is in the list. */
  const show = (index: number, by: 1 | -1) => {
    elapsed.current = 0;
    if (bar.current) bar.current.style.transform = "scaleX(0)";
    setPlaces(({ now: last }) => ({ now: { slot: last.slot + by, index }, before: last }));
  };
  const move = (by: 1 | -1) => show(wrap(now.index + by), by);
  const pick = (index: number) => {
    setPlaying(false);
    if (index !== now.index) show(index, index > now.index ? 1 : -1);
  };

  useTicker(stage, playing, (ms) => {
    if (held.current) return;
    elapsed.current += ms;
    if (elapsed.current >= STOP_MS) move(1);
    else if (bar.current) bar.current.style.transform = `scaleX(${elapsed.current / STOP_MS})`;
  });

  const release = ({ clientX }: PointerEvent) => {
    if (pulledFrom.current === null) return;
    const distance = clientX - pulledFrom.current;
    pulledFrom.current = null;
    held.current = false;
    setPull(0);
    if (Math.abs(distance) > SWIPE) move(distance < 0 ? 1 : -1);
  };

  return (
    <div className="border">
      <div className="grid gap-px border-b bg-border sm:grid-cols-2 lg:grid-cols-4">
        {screenshotGroups.map((group) => (
          <div key={group.label} className="flex flex-col gap-4 bg-background p-4 md:p-6">
            <h3 className="section-title">{group.label}</h3>
            <ul className="flex flex-wrap gap-1.5">
              {group.screens.map((screen) => {
                const index = screenshots.indexOf(screen);
                return (
                  <li key={screen.id}>
                    <button
                      type="button"
                      aria-pressed={index === now.index}
                      onClick={() => pick(index)}
                      className={cn(
                        "cursor-pointer border px-2.5 py-1.5 text-sm outline-none transition-colors duration-500 focus-visible:ring-2 focus-visible:ring-ring",
                        index === now.index
                          ? "border-primary bg-primary text-primary-foreground"
                          : "hover:bg-accent",
                      )}
                    >
                      {screen.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <div className="relative flex items-stretch border-b">
        <p
          aria-live={playing ? "off" : "polite"}
          // Room for two lines, so that the page does not move with every picture.
          className="flex min-h-24 flex-1 flex-col justify-center gap-0.5 px-4 py-3 sm:min-h-0 md:px-6"
        >
          <span className="font-medium">{label}</span>
          <span className="text-muted-foreground text-sm">{text}</span>
        </p>
        <span className="hidden items-center px-4 text-muted-foreground text-sm tabular-nums md:flex">
          {now.index + 1} / {screenshots.length}
        </span>
        <button
          type="button"
          aria-label={playing ? "Pause the screenshots" : "Play the screenshots"}
          onClick={() => setPlaying(!playing)}
          className={control}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button
          type="button"
          aria-label="Previous screenshot"
          onClick={() => move(-1)}
          className={control}
        >
          <ArrowLeftIcon />
        </button>
        <button
          type="button"
          aria-label="Next screenshot"
          onClick={() => move(1)}
          className={control}
        >
          <ArrowRightIcon />
        </button>
        <div
          ref={bar}
          aria-hidden="true"
          className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-foreground"
          style={{ transform: "scaleX(0)" }}
        />
      </div>
      <div
        ref={stage}
        className="dots relative cursor-grab touch-pan-y select-none overflow-hidden py-6 active:cursor-grabbing md:py-10"
        onPointerEnter={({ pointerType }) => {
          if (pointerType === "mouse") held.current = true;
        }}
        onPointerLeave={(event) => {
          release(event);
          held.current = false;
        }}
        onPointerDown={({ clientX, button }) => {
          if (button !== 0) return;
          pulledFrom.current = clientX;
          pulled.current = false;
          held.current = true;
        }}
        onPointerMove={({ clientX }) => {
          if (pulledFrom.current === null) return;
          const distance = clientX - pulledFrom.current;
          if (Math.abs(distance) > 5) pulled.current = true;
          setPull(distance);
        }}
        onPointerUp={(event) => {
          release(event);
          if (event.pointerType === "mouse") held.current = true;
        }}
        onPointerCancel={() => {
          pulledFrom.current = null;
          held.current = false;
          setPull(0);
        }}
        onDragStart={(event) => event.preventDefault()}
        // Letting go of a picture is not a click on it.
        onClickCapture={(event: MouseEvent) => {
          if (!pulled.current) return;
          pulled.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {/* Gives the stage its height. */}
        <div className="mx-auto aspect-[16/10] w-[86%] md:w-[78%]" />
        {[-2, -1, 0, 1, 2].map((offset) => {
          const slot = now.slot + offset;
          const index = slot === before.slot ? before.index : wrap(now.index + offset);
          return (
            <Slide
              key={slot}
              index={index}
              offset={offset}
              pull={pull}
              onPick={() => move(offset < 0 ? -1 : 1)}
            />
          );
        })}
      </div>
    </div>
  );
}

interface SlideProps {
  index: number;
  /** How many places it is to the right of the middle. */
  offset: number;
  pull: number;
  onPick: () => void;
}

function Slide({ index, offset, pull, onPick }: SlideProps) {
  const { id, label, text } = screenshots[index]!;
  const active = offset === 0;
  return (
    <div
      aria-hidden={!active}
      onClick={active ? undefined : onPick}
      style={{
        transform: `translateX(calc(${offset} * (100% + clamp(0.75rem, 2vw, 2rem)) + ${pull}px))`,
      }}
      className={cn(
        "absolute inset-y-6 left-[7%] w-[86%] border bg-background md:inset-y-10 md:left-[11%] md:w-[78%]",
        pull === 0 &&
          "transition-[transform,opacity] duration-1000 ease-[cubic-bezier(0.65,0,0.35,1)] motion-reduce:transition-none",
        active ? "opacity-100" : "cursor-pointer opacity-35 hover:opacity-60",
      )}
    >
      {(["light", "dark"] as const).map((theme) => (
        <a
          key={theme}
          href={screenshotPath(id, theme)}
          target="_blank"
          rel="noreferrer"
          tabIndex={active ? undefined : -1}
          aria-label={`Open the screenshot "${label}" in full size`}
          className={cn(
            "group/shot relative size-full outline-none focus-visible:ring-2 focus-visible:ring-ring",
            !active && "pointer-events-none",
            theme === "light" ? "block dark:hidden" : "hidden dark:block",
          )}
        >
          <img
            src={screenshotPath(id, theme)}
            alt={`The dashboard's page "${label}". ${text}`}
            width={SCREENSHOT_WIDTH}
            height={SCREENSHOT_HEIGHT}
            // The one for the other theme is hidden, and so never loaded.
            loading="lazy"
            className="size-full object-cover"
          />
          {active && (
            <span className="absolute right-2 bottom-2 flex size-8 items-center justify-center border bg-background transition-colors group-hover/shot:bg-primary group-hover/shot:text-primary-foreground sm:right-4 sm:bottom-4 sm:size-10">
              <MaximizeIcon className="size-4" />
            </span>
          )}
        </a>
      ))}
    </div>
  );
}
