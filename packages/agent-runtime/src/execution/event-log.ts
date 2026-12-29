import { randomUUID } from "node:crypto";
import type {
  ExecutionEvent,
  ExecutionEventDraft,
  ExecutionRecord,
  ExecutionStore,
} from "@agentweave/agent-core";
import { AsyncQueue } from "./async-queue.js";

type PendingEvent = ExecutionEventDraft & { timestamp: string };

/**
 * Records one execution's events in order, publishing each one only after it has been stored.
 *
 * Events that arrive during a write are stored together by the next one, with adjacent text deltas
 * merged. The number of writes therefore follows the speed of the store, not of the model.
 */
export class EventLog {
  readonly events = new AsyncQueue<ExecutionEvent>();
  readonly #store: ExecutionStore;
  readonly #onError: (error: unknown) => void;
  #record: ExecutionRecord;
  #pending: PendingEvent[] = [];
  #writing: Promise<void> | undefined;
  #failure: { cause: unknown } | undefined;

  /** `onError` is called if a write fails. Nothing is stored after that. */
  constructor(store: ExecutionStore, record: ExecutionRecord, onError: (error: unknown) => void) {
    this.#store = store;
    this.#record = record;
    this.#onError = onError;
  }

  append(draft: ExecutionEventDraft): void {
    if (this.#failure) return;
    const last = this.#pending.at(-1);
    if (
      draft.type === "agent.output.delta" &&
      last?.type === "agent.output.delta" &&
      last.data.step === draft.data.step
    ) {
      last.data = { ...last.data, text: last.data.text + draft.data.text };
      return;
    }
    this.#pending.push({ ...draft, timestamp: new Date().toISOString() });
    this.#writing ??= this.#write();
  }

  /** Waits for every event to be stored and returns the resulting execution. */
  async close(): Promise<ExecutionRecord> {
    await this.#writing;
    this.events.end(this.#failure);
    if (this.#failure) throw this.#failure.cause;
    return this.#record;
  }

  async #write(): Promise<void> {
    // Lets events appended in the same tick join the first write.
    await Promise.resolve();
    try {
      while (this.#pending.length > 0) {
        const pending = this.#pending;
        this.#pending = [];
        const batch = pending.map((event, index): ExecutionEvent => ({
          ...event,
          id: randomUUID(),
          executionId: this.#record.id,
          sequence: this.#record.lastSequence + index + 1,
        }));
        this.#record = await this.#store.appendEvents(this.#record.id, batch);
        this.events.push(...batch);
      }
    } catch (error) {
      this.#failure = { cause: error };
      this.#onError(error);
    } finally {
      this.#writing = undefined;
    }
  }
}
