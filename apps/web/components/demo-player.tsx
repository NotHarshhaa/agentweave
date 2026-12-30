"use client";

import { Badge } from "@agentweave/ui/components/badge";
import { Button } from "@agentweave/ui/components/button";
import { RunDetails } from "@agentweave/ui/run/run-details";
import { Notice, RunTranscript } from "@agentweave/ui/run/run-transcript";
import { PauseIcon, PlayIcon, RotateCcwIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SLOWDOWN } from "@/lib/playback";
import type { Recording } from "@/lib/playback";
import { recordings } from "@/lib/recordings";
import { usePlayer } from "@/lib/use-player";

export function DemoPlayer() {
  const [selected, setSelected] = useState(0);
  const { id, summary, recording } = recordings[selected]!;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <div role="group" aria-label="Recorded runs" className="flex flex-wrap gap-2">
          {recordings.map(({ id: other, label }, index) => (
            <Button
              key={other}
              variant={index === selected ? "default" : "outline"}
              aria-pressed={index === selected}
              onClick={() => setSelected(index)}
            >
              {label}
            </Button>
          ))}
        </div>
        <p className="text-muted-foreground">{summary}</p>
      </div>
      <Player key={id} recording={recording} />
    </div>
  );
}

function Player({ recording }: { recording: Recording }) {
  const player = usePlayer(recording);
  const frame = useStartWhenVisible(player.play, player.skipToEnd);
  const PlayPauseIcon = player.playing ? PauseIcon : PlayIcon;
  const percent = Math.round(player.progress * 100);

  return (
    <div ref={frame} className="overflow-hidden rounded-xl border bg-background shadow-sm">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={player.playing ? "Pause" : player.ended ? "Play again" : "Play"}
          onClick={player.toggle}
        >
          <PlayPauseIcon />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Restart" onClick={player.restart}>
          <RotateCcwIcon />
        </Button>
        <div
          role="progressbar"
          aria-label="Replay"
          aria-valuenow={percent}
          className="ticks h-3 min-w-8 flex-1 overflow-hidden text-foreground/40"
        >
          <div className="h-full bg-foreground" style={{ width: `${percent}%` }} />
        </div>
        <Badge variant="outline" className="font-normal">
          <span>
            Recorded run<span className="hidden sm:inline">, slowed down {SLOWDOWN}×</span>
          </span>
        </Badge>
      </div>
      <div className="flex h-[34rem]">
        <div className="flex min-w-0 flex-1 flex-col">
          <RunTranscript prompt={recording.prompt} run={player.run}>
            {player.wait && (
              <Notice
                title="The worker was killed here"
                text={`Another worker takes over. This took ${player.wait.seconds} seconds, shortened for the demo.`}
              />
            )}
          </RunTranscript>
        </div>
        <aside
          aria-label="Run details"
          className="hidden w-72 shrink-0 overflow-y-auto border-l md:block"
        >
          <RunDetails run={player.run} agentName="Assistant" now={player.now} />
        </aside>
      </div>
    </div>
  );
}

/** Plays once the demo scrolls into view, or shows the result to people who prefer no motion. */
function useStartWhenVisible(play: () => void, skipToEnd: () => void) {
  const frame = useRef<HTMLDivElement>(null);
  const start = useRef({ play, skipToEnd });
  useEffect(() => {
    if (!frame.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      start.current.skipToEnd();
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        start.current.play();
      },
      { threshold: 0.3 },
    );
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  return frame;
}
