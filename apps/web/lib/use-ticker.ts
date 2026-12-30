import { useEffect, useRef } from "react";
import type { RefObject } from "react";

/** Calls back with the milliseconds that have passed, but only while the element is in view. */
export function useTicker(
  element: RefObject<HTMLElement | null>,
  running: boolean,
  tick: (ms: number) => void,
) {
  const latest = useRef(tick);
  useEffect(() => {
    latest.current = tick;
  });
  useEffect(() => {
    if (!running || !element.current) return;
    let frame = 0;
    let before = 0;
    const loop = (now: number) => {
      // 30 times a second is plenty. A tab that was in the background must not jump ahead.
      if (now - before >= 32) {
        if (before > 0) latest.current(Math.min(100, now - before));
        before = now;
      }
      frame = requestAnimationFrame(loop);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        cancelAnimationFrame(frame);
        before = 0;
        if (entry?.isIntersecting) frame = requestAnimationFrame(loop);
      },
      { threshold: 0.15 },
    );
    observer.observe(element.current);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [element, running]);
}
