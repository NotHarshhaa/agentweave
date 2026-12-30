"use client";

import { applyEvent, emptyRun } from "@agentweave/ui/run/run-view";
import { useEffect, useMemo, useState } from "react";
import { createPlayback, recordedTime } from "./playback";
import type { Recording } from "./playback";

const TICK_MS = 50;

export function usePlayer(recording: Recording) {
  const playback = useMemo(() => createPlayback(recording), [recording]);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const ended = position >= playback.duration;

  useEffect(() => {
    if (!playing || ended) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const passed = now - last;
      last = now;
      setPosition((current) => Math.min(playback.duration, current + passed));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, ended, playback]);

  const shown = playback.events.filter(({ at }) => at <= position).length;
  const run = useMemo(
    () =>
      playback.events
        .slice(0, shown)
        .map(({ event }) => event)
        .reduce(applyEvent, emptyRun),
    [playback, shown],
  );

  return {
    run,
    now: recordedTime(playback, position),
    wait: playback.waits.find(({ from, to }) => position >= from && position < to),
    progress: position / playback.duration,
    playing: playing && !ended,
    ended,
    toggle: () => {
      if (ended) setPosition(0);
      setPlaying(ended || !playing);
    },
    play: () => setPlaying(true),
    restart: () => {
      setPosition(0);
      setPlaying(true);
    },
    skipToEnd: () => setPosition(playback.duration),
  };
}
