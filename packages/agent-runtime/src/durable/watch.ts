import { isTerminalStatus } from "@agentweave/agent-core";
import type { ExecutionStore } from "@agentweave/agent-core";

const CHECK_MS = 1000;

export interface ExecutionWatch {
  /** Aborted when the work must stop. */
  signal: AbortSignal;
  /** Why it was aborted: the execution ended, for example by being cancelled, or time ran out. */
  readonly stopped: "ended" | "timeout" | undefined;
  /** Aborts the signal for another reason. */
  abort(): void;
  /** Call this when the work is over. */
  close(): void;
}

/** Tells work in progress when to stop, by checking on its execution once a second. */
export function watchExecution(
  store: ExecutionStore,
  executionId: string,
  remainingMs: number,
): ExecutionWatch {
  const controller = new AbortController();
  let stopped: ExecutionWatch["stopped"];
  let closed = false;
  let check: NodeJS.Timeout;

  const stop = (reason: ExecutionWatch["stopped"]) => {
    if (closed) return;
    stopped = reason;
    close();
    controller.abort();
  };
  const close = () => {
    closed = true;
    clearTimeout(limit);
    clearTimeout(check);
  };
  const limit = setTimeout(() => stop("timeout"), remainingMs);
  const checkLater = () => {
    check = setTimeout(() => {
      store
        .getExecution(executionId)
        .then((execution) => {
          if (execution && isTerminalStatus(execution.status)) stop("ended");
        })
        // The store may be back at the next check. If not, the work fails when it records its result.
        .catch(() => {})
        .finally(() => {
          if (!closed) checkLater();
        });
    }, CHECK_MS);
  };
  checkLater();

  return {
    signal: controller.signal,
    get stopped() {
      return stopped;
    },
    abort: () => controller.abort(),
    close,
  };
}
