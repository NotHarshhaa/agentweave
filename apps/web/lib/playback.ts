import type { ExecutionEvent, ExecutionEventDraft } from "@agentweave/agent-core";

export interface Recording {
  prompt: string;
  events: (ExecutionEventDraft & { timestamp: string })[];
}

/** Agents work faster than people read, so recordings play at a third of their speed. */
export const SLOWDOWN = 3;
/** Longer silences are cut to `SHORT_WAIT_MS`, and the player says so. */
const LONG_WAIT_MS = 5000;
const SHORT_WAIT_MS = 4000;

export interface Playback {
  /** Each event, and when it appears in the replay. */
  events: { at: number; event: ExecutionEvent }[];
  duration: number;
  waits: { from: number; to: number; seconds: number }[];
}

export function createPlayback(recording: Recording): Playback {
  const events: Playback["events"] = [];
  const waits: Playback["waits"] = [];
  let at = 0;
  let previous: number | undefined;
  recording.events.forEach((draft, index) => {
    const time = Date.parse(draft.timestamp);
    const pause = time - (previous ?? time);
    if (pause > LONG_WAIT_MS) {
      waits.push({ from: at, to: at + SHORT_WAIT_MS, seconds: Math.round(pause / 1000) });
      at += SHORT_WAIT_MS;
    } else {
      at += pause * SLOWDOWN;
    }
    previous = time;
    const event = { ...draft, id: String(index), executionId: "recording", sequence: index + 1 };
    events.push({ at, event });
  });
  return { events, duration: at, waits };
}

/** The time on the recording's own clock, so that durations are the real ones. */
export function recordedTime({ events }: Playback, position: number): number {
  const next = events.findIndex(({ at }) => at > position);
  const last = events.at(next === -1 ? -1 : Math.max(0, next - 1))!;
  const from = Date.parse(last.event.timestamp);
  const following = events[next];
  if (!following) return from;
  const share = (position - last.at) / (following.at - last.at);
  return from + Math.max(0, share) * (Date.parse(following.event.timestamp) - from);
}
