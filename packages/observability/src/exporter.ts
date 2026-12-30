import type { ExecutionEvent, ExecutionRecord } from "@agentweave/agent-core";
import { sendTraces } from "./otlp.js";
import type { OtlpOptions } from "./otlp.js";
import { buildTrace } from "./trace.js";

/** Runs whose trace has to be sent. `TraceQueue` in packages/database is one. */
export interface PendingTraces {
  /** Keeps the runs if `send` rejects, so that they are tried again. Returns how many there were. */
  take(
    options: { since: Date; limit: number },
    send: (
      runs: ExecutionRecord[],
      store: { listEvents(executionId: string): Promise<ExecutionEvent[]> },
    ) => Promise<void>,
  ): Promise<number>;
}

export interface TraceExportOptions {
  queue: PendingTraces;
  collector: OtlpOptions;
  /** Defaults to 5 seconds. */
  intervalMs?: number;
  onError: (error: unknown) => void;
}

const BATCH = 20;
/** Runs that ended longer ago are not sent, for example when somebody first sets up a collector. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_WAIT_MS = 60_000;

/** Sends the traces of runs once they have ended, until the returned function is called. */
export function startTraceExport({
  queue,
  collector,
  intervalMs = 5000,
  onError,
}: TraceExportOptions): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let waitMs = intervalMs;
  const run = async () => {
    try {
      const options = { since: new Date(Date.now() - MAX_AGE_MS), limit: BATCH };
      const count = await queue.take(options, async (runs, store) => {
        const traces = [];
        for (const one of runs) traces.push(buildTrace(one, await store.listEvents(one.id)));
        await sendTraces(traces, collector);
      });
      waitMs = count === BATCH ? 0 : intervalMs;
    } catch (error) {
      onError(error);
      // A collector that is down is not asked all the time.
      waitMs = Math.min(Math.max(waitMs, intervalMs) * 2, MAX_WAIT_MS);
    }
    if (!stopped) timer = setTimeout(() => void run(), waitMs);
  };
  void run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
