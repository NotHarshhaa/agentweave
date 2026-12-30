"use client";

import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { useSidebar } from "@agentweave/ui/components/sidebar";
import {
  clampWidth,
  cssWidth,
  DEFAULT_WIDTH,
  MAX_WIDTH,
  MIN_WIDTH,
  WIDTH_COOKIE,
  widthAt,
} from "@/lib/sidebar-width";

const STEP = 16;
const YEAR = 60 * 60 * 24 * 365;

/** The edge of the sidebar. Drag it, or focus it and use the arrow keys. */
export function SidebarResizer({ initialWidth }: { initialWidth: number }) {
  const { open, setOpen, isMobile } = useSidebar();
  const [width, setWidth] = useState(initialWidth);
  const [dragging, setDragging] = useState(false);
  const handle = useRef<HTMLDivElement>(null);
  // Pointer events can come faster than React renders, so they cannot rely on the state above.
  const drag = useRef({ active: false, width: initialWidth, before: initialWidth, open });
  if (isMobile) return null;

  const wrapper = () =>
    handle.current?.closest<HTMLElement>('[data-slot="sidebar-wrapper"]') ?? null;

  /** Null leaves only the icons, and keeps the width for when it opens again. */
  const resize = (next: number | null) => {
    if ((next !== null) !== drag.current.open) {
      drag.current.open = next !== null;
      setOpen(next !== null);
    }
    if (next === null) return;
    drag.current.width = next;
    setWidth(next);
    wrapper()?.style.setProperty("--sidebar-width", cssWidth(next));
  };
  const save = (value: number) => {
    document.cookie = `${WIDTH_COOKIE}=${value}; path=/; max-age=${YEAR}; samesite=lax`;
  };
  const stop = () => {
    if (!drag.current.active) return;
    drag.current.active = false;
    setDragging(false);
    delete wrapper()?.dataset.resizing;
    if (!drag.current.open) {
      // On its way to the icons it passed narrower widths, which nobody chose.
      const { before } = drag.current;
      drag.current.width = before;
      setWidth(before);
      wrapper()?.style.setProperty("--sidebar-width", cssWidth(before));
    }
    save(drag.current.width);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const targets: Record<string, number | null> = {
      // One step past the narrowest width leaves the icons, and one step back opens it again.
      ArrowLeft: !open || width === MIN_WIDTH ? null : clampWidth(width - STEP),
      ArrowRight: open ? clampWidth(width + STEP) : width,
      Home: MIN_WIDTH,
      End: MAX_WIDTH,
      Enter: open ? null : width,
    };
    const target = targets[event.key];
    if (target === undefined) return;
    event.preventDefault();
    drag.current.open = open;
    resize(target);
    if (target !== null) save(target);
  };

  return (
    <div
      ref={handle}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={MAX_WIDTH}
      aria-valuenow={width}
      aria-valuetext={open ? `${width} pixels` : "Collapsed"}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      data-dragging={dragging || undefined}
      className="group/resizer absolute inset-y-0 -right-1.5 z-20 flex w-3 cursor-col-resize touch-none items-center justify-center outline-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        // The button in the header opens and closes it as well.
        drag.current = { active: true, width, before: width, open };
        setDragging(true);
        // Without this, the width would trail behind the pointer.
        const element = wrapper();
        if (element) element.dataset.resizing = "";
      }}
      onPointerMove={(event) => drag.current.active && resize(widthAt(event.clientX))}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onDoubleClick={() => {
        drag.current.open = open;
        resize(DEFAULT_WIDTH);
        save(DEFAULT_WIDTH);
      }}
      onKeyDown={onKeyDown}
    >
      <span className="absolute inset-y-0 w-0.5 bg-foreground opacity-0 transition-opacity group-hover/resizer:opacity-100 group-focus-visible/resizer:opacity-100 group-data-dragging/resizer:opacity-100" />
      <span className="h-8 w-1 bg-foreground/30 group-hover/resizer:bg-foreground group-focus-visible/resizer:bg-foreground group-data-dragging/resizer:bg-foreground" />
    </div>
  );
}
