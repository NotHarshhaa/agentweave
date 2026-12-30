import { describe, expect, it } from "vitest";
import { advance, kill, newRun, STEP_MS, steps, TAKEOVER_MS } from "../lib/crash-simulation";
import { patterns, schedule, statusAt, TRAVEL_MS, WORK_MS } from "../lib/workflow-patterns";

describe("the crash simulation", () => {
  it("loses only the step in progress, then goes on with the other worker", () => {
    const run = advance(advance(newRun, STEP_MS), STEP_MS / 2);
    expect(run).toMatchObject({ step: 1, progress: 0.5, worker: "A" });
    const down = kill(run);
    expect(down).toMatchObject({ step: 1, progress: 0, status: "down", crashes: 1 });
    expect(kill(down)).toBe(down);
    expect(advance(down, TAKEOVER_MS)).toMatchObject({ step: 1, worker: "B", status: "running" });
  });

  it("ends after the last step", () => {
    const done = steps.reduce((run) => advance(run, STEP_MS), newRun);
    expect(done.status).toBe("done");
    expect(kill(done)).toBe(done);
  });
});

describe("the workflow patterns", () => {
  const [, parallel, approval] = patterns as [never, (typeof patterns)[0], (typeof patterns)[0]];

  it("runs independent steps at the same time", () => {
    const times = schedule(parallel, null);
    expect(times.get("prices")).toEqual(times.get("specs"));
    expect(times.get("summary")!.start).toBe(2 * WORK_MS + 2 * TRAVEL_MS);
  });

  it("waits for a person", () => {
    expect(schedule(approval, null).get("reply")!.start).toBe(Infinity);
    const times = schedule(approval, { approved: true, at: 9000 });
    expect(times.get("reply")!.start).toBe(9000 + TRAVEL_MS);
    expect(statusAt(times.get("refund")!, 8999)).toBe("active");
    expect(statusAt(times.get("refund")!, 9000)).toBe("done");
  });

  it("lists every step after those it depends on", () => {
    for (const { nodes } of patterns) {
      nodes.forEach(({ after }, index) => {
        const earlier = nodes.slice(0, index).map(({ id }) => id);
        expect(earlier).toEqual(expect.arrayContaining(after));
      });
    }
  });
});
