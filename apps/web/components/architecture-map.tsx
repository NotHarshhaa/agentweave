"use client";

import { Button } from "@agentweave/ui/components/button";
import { cn } from "@agentweave/ui/lib/utils";
import { PauseIcon, PlayIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import {
  api,
  control,
  data,
  execution,
  lineBetween,
  links,
  models,
  partById,
  people,
  tour,
} from "@/lib/architecture";
import type { Box, Part } from "@/lib/architecture";
import { useAutoplay } from "@/lib/use-autoplay";
import { useTicker } from "@/lib/use-ticker";

const STOP_MS = 2600;

/** The platform as a map. It follows a request until somebody picks a part to look at. */
export function ArchitectureMap() {
  const map = useRef<HTMLDivElement>(null);
  const boxes = useBoxes(map);
  const [selected, setSelected] = useState(tour[0]!);
  const [playing, setPlaying] = useAutoplay();
  const elapsed = useRef(0);

  useTicker(map, playing, (ms) => {
    elapsed.current += ms;
    if (elapsed.current < STOP_MS) return;
    elapsed.current = 0;
    setSelected((now) => tour[(tour.indexOf(now) + 1) % tour.length]!);
  });
  const select = (id: string) => {
    setPlaying(false);
    setSelected(id);
  };

  const to = links.filter(([from]) => from === selected).map(([, id]) => id);
  const from = links.filter(([, id]) => id === selected).map(([id]) => id);
  const neighbors = new Set([...to, ...from]);
  const tile = (part: Part) => (
    <Tile
      key={part.id}
      part={part}
      selected={part.id === selected}
      near={neighbors.has(part.id)}
      onSelect={() => select(part.id)}
    />
  );
  const part = partById.get(selected)!;

  return (
    <div className="border">
      <div ref={map} className="dots relative flex flex-col gap-10 p-4 md:p-8 lg:gap-12">
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
          {links.map(([a, b]) => {
            const [start, end] = [boxes.get(a), boxes.get(b)];
            if (!start || !end) return null;
            const active = a === selected || b === selected;
            return (
              <line
                key={`${a}-${b}`}
                {...lineBetween(start, end)}
                strokeLinecap="round"
                strokeDasharray="0 9"
                strokeWidth={active ? 5 : 2.5}
                className={cn("stroke-foreground", active ? "dot-flow" : "opacity-30")}
              />
            );
          })}
        </svg>
        {tile(people)}
        <Plane title="Control plane">
          <div className="grid grid-cols-2 gap-6 md:grid-cols-3 lg:grid-cols-5 lg:gap-8">
            {control.map(tile)}
          </div>
          {tile(api)}
        </Plane>
        <Plane title="Execution plane">
          <div className="grid grid-cols-2 gap-6 md:grid-cols-3 lg:grid-cols-5 lg:gap-8">
            {execution.map(tile)}
          </div>
        </Plane>
        <div className="grid gap-10 lg:grid-cols-[3fr_1fr] lg:gap-8">
          <Plane title="Data and infrastructure">
            <div className="grid grid-cols-2 gap-6 md:grid-cols-3 lg:gap-8">{data.map(tile)}</div>
          </Plane>
          <Plane title="Outside">{tile(models)}</Plane>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-px border-t bg-border lg:grid-cols-[2fr_1fr_1fr_auto]">
        <div className="col-span-2 flex min-h-44 flex-col gap-2 bg-background p-6 lg:col-span-1">
          <h3 className="flex flex-wrap items-center gap-3 text-2xl tracking-tight">
            {part.label}
            <span className="border px-2 py-0.5 text-xs tracking-normal">
              {part.planned ? "Planned" : part === people ? "You" : "Built"}
            </span>
          </h3>
          <p className="max-w-lg text-muted-foreground text-sm leading-relaxed">{part.text}</p>
        </div>
        <Neighbors title="Reached from" ids={from} onSelect={select} />
        <Neighbors title="Goes on to" ids={to} onSelect={select} />
        <Button
          className="col-span-2 h-full min-h-14 px-8 lg:col-span-1"
          onClick={() => {
            // From a part that no request passes, it starts at the beginning.
            if (!playing && !tour.includes(selected)) setSelected(tour[0]!);
            elapsed.current = 0;
            setPlaying(!playing);
          }}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
          {playing ? "Pause" : "Follow a request"}
        </Button>
      </div>
    </div>
  );
}

function Plane({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={title}
      className="flex flex-col gap-8 border border-input p-4 lg:p-6"
    >
      <span aria-hidden="true" className="section-title relative w-fit bg-background px-2 text-sm">
        {title}
      </span>
      {children}
    </div>
  );
}

function Tile({
  part,
  selected,
  near,
  onSelect,
}: {
  part: Part;
  selected: boolean;
  near: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      data-part={part.id}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        // Above the lines, which end behind it.
        "relative flex min-h-20 w-full cursor-pointer items-center border p-4 text-left font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        selected
          ? "border-primary bg-primary text-primary-foreground"
          : near
            ? "border-foreground bg-background"
            : "border-input bg-background hover:border-foreground",
        part.planned && "border-dashed",
      )}
    >
      {part.label}
      {part.planned && <span className="absolute top-1.5 right-2 text-[10px]">Planned</span>}
    </button>
  );
}

function Neighbors({
  title,
  ids,
  onSelect,
}: {
  title: string;
  ids: string[];
  onSelect: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2 min-h-64 bg-background p-6 text-sm">
      <span className="text-muted-foreground text-xs">{title}</span>
      {ids.length === 0 && <span>Nothing</span>}
      {ids.map((id) => (
        <button
          key={id}
          type="button"
          onClick={() => onSelect(id)}
          className="w-fit cursor-pointer text-left underline-offset-4 outline-none hover:underline focus-visible:underline"
        >
          {partById.get(id)!.label}
        </button>
      ))}
    </div>
  );
}

/** Where each part is on the map, measured again whenever the layout changes. */
function useBoxes(map: RefObject<HTMLDivElement | null>) {
  const [boxes, setBoxes] = useState(new Map<string, Box>());
  useEffect(() => {
    const element = map.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const origin = element.getBoundingClientRect();
      setBoxes(
        new Map(
          [...element.querySelectorAll<HTMLElement>("[data-part]")].map((tile) => {
            const { x, y, width, height } = tile.getBoundingClientRect();
            return [tile.dataset.part!, { x: x - origin.x, y: y - origin.y, width, height }];
          }),
        ),
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [map]);
  return boxes;
}
