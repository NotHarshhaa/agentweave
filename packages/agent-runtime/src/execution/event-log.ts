import { numberEvents } from "@agentweave/agent-core";
import type {
  ExecutionEvent,
  ExecutionEventDraft,
  ExecutionRecord,
  ExecutionStore,
} from "@agentweave/agent-core";
import { AsyncQueue } from "./async-queue.js";
import { EventWriter } from "./event-writer.js";

/** Records one execution's events in order, publishing each one only after it has been stored. */
export class EventLog {
  readonly events = new AsyncQueue<ExecutionEvent>();
  readonly #writer: EventWriter<ExecutionEventDraft>;
  #record: ExecutionRecord;

  /** `onError` is called if a write fails. Nothing is stored after that. */
  constructor(store: ExecutionStore, record: ExecutionRecord, onError: (error: unknown) => void) {
    this.#record = record;
    this.#writer = new EventWriter(async (pending) => {
      const batch = numberEvents(this.#record, pending);
      this.#record = await store.appendEvents(this.#record.id, batch);
      this.events.push(...batch);
    }, onError);
  }

  append(draft: ExecutionEventDraft): void {
    this.#writer.append(draft);
  }

  /** Waits for every event to be stored and returns the resulting execution. */
  async close(): Promise<ExecutionRecord> {
    await this.#writer.settle();
    const { failure } = this.#writer;
    this.events.end(failure);
    if (failure) throw failure.cause;
    return this.#record;
  }
}
