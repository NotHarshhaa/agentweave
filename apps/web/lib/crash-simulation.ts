/** A simplified run, to show how work moves to another worker. Times are shorter than in reality. */
export const steps = ["Plan", "Search", "Read", "Calculate", "Write", "Check"];
export type Worker = "A" | "B";

export interface CrashRun {
  /** The step in progress. Those before it are saved. */
  step: number;
  /** From 0 to 1. */
  progress: number;
  worker: Worker;
  status: "running" | "down" | "done";
  /** Milliseconds until the other worker takes over. */
  wait: number;
  crashes: number;
}

export const STEP_MS = 2200;
export const TAKEOVER_MS = 1800;

export const newRun: CrashRun = {
  step: 0,
  progress: 0,
  worker: "A",
  status: "running",
  wait: 0,
  crashes: 0,
};

export const otherWorker = (worker: Worker): Worker => (worker === "A" ? "B" : "A");

/** The step in progress is lost, and nothing else. */
export function kill(run: CrashRun): CrashRun {
  if (run.status !== "running") return run;
  return { ...run, progress: 0, status: "down", wait: TAKEOVER_MS, crashes: run.crashes + 1 };
}

export function advance(run: CrashRun, ms: number): CrashRun {
  if (run.status === "done") return run;
  if (run.status === "down") {
    if (run.wait > ms) return { ...run, wait: run.wait - ms };
    return { ...run, wait: 0, status: "running", worker: otherWorker(run.worker) };
  }
  const progress = run.progress + ms / STEP_MS;
  if (progress < 1) return { ...run, progress };
  const step = run.step + 1;
  return { ...run, step, progress: 0, status: step === steps.length ? "done" : "running" };
}
