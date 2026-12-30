"use client";

import { cn } from "@agentweave/ui/lib/utils";
import { useEffect, useRef } from "react";
import type { Shape } from "@/lib/dot-shapes";

const TAU = Math.PI * 2;
/** How far the pointer pushes dots away, in pixels. */
const PUSH_RADIUS = 90;

/**
 * A field of dots that grow to form a shape, flow into the next one when it changes, and make way
 * for the pointer. It rests while out of view, and stands still for people who prefer no motion.
 */
export function DotCanvas({
  shape,
  gap = 11,
  className,
}: {
  shape: Shape;
  /** Pixels from one dot to the next. */
  gap?: number;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef({ shape, since: 0, redraw: () => {} });

  useEffect(() => {
    current.current.shape = shape;
    current.current.since = performance.now();
    current.current.redraw();
  }, [shape]);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    const sampler = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!element || !context || !sampler) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pointer = { x: 0, y: 0, inside: false, lookX: 0, lookY: 0 };
    let ripples: { x: number; y: number; at: number }[] = [];
    let columns = 0;
    let rows = 0;
    let sizes = new Float32Array(0);
    let frame = 0;
    let visible = false;

    const resize = () => {
      const { width, height } = element.getBoundingClientRect();
      const density = Math.min(window.devicePixelRatio || 1, 2);
      element.width = Math.round(width * density);
      element.height = Math.round(height * density);
      context.setTransform(density, 0, 0, density, 0, 0);
      columns = Math.max(1, Math.floor(width / gap));
      rows = Math.max(1, Math.floor(height / gap));
      sampler.canvas.width = columns;
      sampler.canvas.height = rows;
      sizes = new Float32Array(columns * rows);
    };

    const paint = (now: number, instant: boolean) => {
      const { clientWidth: width, clientHeight: height } = element;
      const time = instant ? 0 : now / 1000;
      const scale = Math.min(columns, rows) / 2;

      // The shape is drawn with one pixel for each dot. How full a pixel is gives the dot's size.
      sampler.setTransform(1, 0, 0, 1, 0, 0);
      sampler.globalAlpha = 1;
      sampler.clearRect(0, 0, columns, rows);
      sampler.setTransform(scale, 0, 0, scale, columns / 2, rows / 2);
      sampler.fillStyle = sampler.strokeStyle = "#000";
      sampler.save();
      current.current.shape({
        context: sampler,
        time,
        look: { x: pointer.lookX, y: pointer.lookY },
        reach: { x: columns / 2 / scale, y: rows / 2 / scale },
      });
      sampler.restore();
      const pixels = sampler.getImageData(0, 0, columns, rows).data;

      const left = (width - (columns - 1) * gap) / 2;
      const top = (height - (rows - 1) * gap) / 2;
      const age = (now - current.current.since) / 1000;
      const small = new Path2D();
      const large = new Path2D();
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          const index = row * columns + column;
          let x = left + column * gap;
          let y = top + row * gap;
          // A new shape spreads from the middle.
          const wait = Math.hypot(column / columns - 0.5, row / rows - 0.5) * 0.7;
          const target = pixels[index * 4 + 3]! / 255;
          if (instant) sizes[index] = target;
          else if (age > wait) sizes[index]! += (target - sizes[index]!) * 0.14;
          let size = sizes[index]!;

          if (pointer.inside) {
            const dx = x - pointer.x;
            const dy = y - pointer.y;
            const distance = Math.hypot(dx, dy) || 1;
            const force = Math.max(0, 1 - distance / PUSH_RADIUS) ** 2;
            x += (dx / distance) * force * 16;
            y += (dy / distance) * force * 16;
            size = Math.min(1, size + force * 0.25);
          }
          for (const ripple of ripples) {
            const off = Math.hypot(x - ripple.x, y - ripple.y) - ((now - ripple.at) / 1000) * 420;
            size = Math.min(1, size + Math.max(0, 1 - Math.abs(off) / 34) * 0.6);
          }
          const breath = instant ? 0 : Math.sin(time * 1.6 + column * 0.22 + row * 0.16) * 0.12;
          const radius = gap * (0.075 + size * (0.33 + breath * 0.3));
          const path = size > 0.12 ? large : small;
          path.moveTo(x + radius, y);
          path.arc(x, y, radius, 0, TAU);
        }
      }
      context.clearRect(0, 0, width, height);
      context.fillStyle = getComputedStyle(element).color;
      context.globalAlpha = 0.28;
      context.fill(small);
      context.globalAlpha = 1;
      context.fill(large);
    };

    const loop = (now: number) => {
      pointer.lookX +=
        ((pointer.inside ? lookAt(pointer.x, element.clientWidth) : 0) - pointer.lookX) * 0.1;
      pointer.lookY +=
        ((pointer.inside ? lookAt(pointer.y, element.clientHeight) : 0) - pointer.lookY) * 0.1;
      ripples = ripples.filter(({ at }) => now - at < 2500);
      paint(now, false);
      frame = requestAnimationFrame(loop);
    };
    const update = () => {
      cancelAnimationFrame(frame);
      if (still.matches) paint(performance.now(), true);
      else if (visible) frame = requestAnimationFrame(loop);
    };
    current.current.redraw = () => still.matches && update();

    const locate = (event: PointerEvent) => {
      const box = element.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    const move = (event: PointerEvent) => {
      const { x, y } = locate(event);
      const inside = x >= 0 && y >= 0 && x <= element.clientWidth && y <= element.clientHeight;
      Object.assign(pointer, { x, y, inside });
    };
    const leave = () => (pointer.inside = false);
    // A finger that is lifted no longer points at anything.
    const lift = (event: PointerEvent) => event.pointerType !== "mouse" && leave();
    const press = (event: PointerEvent) =>
      ripples.push({ ...locate(event), at: performance.now() });

    const sizeObserver = new ResizeObserver(() => {
      resize();
      update();
    });
    const viewObserver = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      update();
    });
    // The color comes from the theme, so a still picture has to be painted again with it.
    const themeObserver = new MutationObserver(() => still.matches && update());
    sizeObserver.observe(element);
    viewObserver.observe(element);
    themeObserver.observe(document.documentElement, { attributeFilter: ["class"] });
    still.addEventListener("change", update);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", lift);
    window.addEventListener("pointercancel", lift);
    document.addEventListener("pointerleave", leave);
    element.addEventListener("pointerdown", press);
    return () => {
      cancelAnimationFrame(frame);
      sizeObserver.disconnect();
      viewObserver.disconnect();
      themeObserver.disconnect();
      still.removeEventListener("change", update);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", lift);
      window.removeEventListener("pointercancel", lift);
      document.removeEventListener("pointerleave", leave);
      element.removeEventListener("pointerdown", press);
    };
  }, [gap]);

  return <canvas ref={canvas} aria-hidden="true" className={cn("block size-full", className)} />;
}

const lookAt = (position: number, length: number) => (position / length) * 2 - 1;
