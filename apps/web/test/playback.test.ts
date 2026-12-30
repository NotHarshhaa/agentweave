import { applyEvent, emptyRun } from "@agentweave/ui/run/run-view";
import { executionEventDraftSchema } from "@agentweave/agent-core";
import { describe, expect, it } from "vitest";
import { createPlayback, recordedTime, SLOWDOWN } from "../lib/playback";
import type { Recording } from "../lib/playback";
import { recordings } from "../lib/recordings";

const start = Date.parse("2026-01-01T00:00:00.000Z");
const at = (ms: number) => new Date(start + ms).toISOString();
const example: Recording = {
  prompt: "Hi",
  events: [
    { type: "agent.step.started", timestamp: at(0), data: { step: 1 } },
    { type: "agent.output.delta", timestamp: at(100), data: { step: 1, text: "a" } },
    { type: "agent.output.delta", timestamp: at(30_100), data: { step: 1, text: "b" } },
  ],
};

describe("createPlayback", () => {
  const playback = createPlayback(example);

  it("slows events down, and cuts long waits short", () => {
    const cut = 100 * SLOWDOWN;
    expect(playback.events.map((event) => event.at)).toEqual([0, cut, cut + 4000]);
    expect(playback.waits).toEqual([{ from: cut, to: cut + 4000, seconds: 30 }]);
  });

  it("keeps the recording's own clock", () => {
    expect(recordedTime(playback, 0)).toBe(start);
    expect(recordedTime(playback, 100 * SLOWDOWN + 2000)).toBe(start + 15_100);
    expect(recordedTime(playback, playback.duration)).toBe(start + 30_100);
  });
});

describe.each(recordings)("the recording $id", ({ recording }) => {
  it("is valid and complete", () => {
    for (const { type, data } of recording.events) {
      executionEventDraftSchema.parse({ type, data });
    }
    const run = createPlayback(recording)
      .events.map(({ event }) => event)
      .reduce(applyEvent, emptyRun);
    expect(run.status).toBe("completed");
  });

  it("holds no keys", () => {
    expect(JSON.stringify(recording)).not.toMatch(/aw_[\w-]{20}|AIza|sk-/);
  });
});
