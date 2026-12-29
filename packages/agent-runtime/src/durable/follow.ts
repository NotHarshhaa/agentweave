import { setTimeout as sleep } from "node:timers/promises";
import { ExecutionNotFoundError, isTerminalStatus } from "@agentweave/agent-core";
import type { ExecutionEvent, ExecutionRecord, ExecutionStore } from "@agentweave/agent-core";

const POLL_MS = 250;

export interface FollowOptions {
  /** Defaults to 0, which starts at the first event. */
  afterSequence?: number;
  /** Stops following when aborted. The execution carries on. */
  abortSignal?: AbortSignal;
}

/**
 * Yields an execution's events until it ends, whichever process runs it. A reader that lost its
 * connection continues from the last event it saw by passing that event's `sequence`.
 */
export async function* followExecution(
  store: ExecutionStore,
  executionId: string,
  { afterSequence = 0, abortSignal }: FollowOptions = {},
): AsyncGenerator<ExecutionEvent, void, undefined> {
  let last = afterSequence;
  while (true) {
    // Read before the events, so that none can be added between an end seen here and the last read.
    const execution = await getExecution(store, executionId);
    if (execution.lastSequence > last) {
      for (const event of await store.listEvents(executionId, { afterSequence: last })) {
        last = event.sequence;
        yield event;
      }
    }
    if (isTerminalStatus(execution.status)) return;
    try {
      await sleep(POLL_MS, undefined, { signal: abortSignal });
    } catch {
      return;
    }
  }
}

/** Waits until an execution ends, whichever process runs it. */
export async function waitForExecution(
  store: ExecutionStore,
  executionId: string,
): Promise<ExecutionRecord> {
  while (true) {
    const execution = await getExecution(store, executionId);
    if (isTerminalStatus(execution.status)) return execution;
    await sleep(POLL_MS);
  }
}

async function getExecution(store: ExecutionStore, executionId: string): Promise<ExecutionRecord> {
  const execution = await store.getExecution(executionId);
  if (!execution) throw new ExecutionNotFoundError(executionId);
  return execution;
}
