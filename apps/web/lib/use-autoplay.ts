import { useState, useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Plays by itself, except for people who prefer less motion. They have to start it. */
export function useAutoplay(): [playing: boolean, setPlaying: (playing: boolean) => void] {
  const reduced = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
  const [chosen, setChosen] = useState<boolean | null>(null);
  return [chosen ?? !reduced, setChosen];
}
