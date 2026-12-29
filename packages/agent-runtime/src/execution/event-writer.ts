import type { ExecutionEventDraft, TimedEventDraft } from "@agentweave/agent-core";

type Timed<Draft> = Draft extends unknown ? Draft & { timestamp: string } : never;

/**
 * Writes events in order. Those that arrive during a write are written together by the next one,
 * with adjacent text deltas merged. The number of writes therefore follows the speed of the store,
 * not of the model.
 */
export class EventWriter<Draft extends ExecutionEventDraft> {
  readonly #write: (events: Timed<Draft>[]) => Promise<void>;
  readonly #onError: (error: unknown) => void;
  #pending: Timed<Draft>[] = [];
  #writing: Promise<void> | undefined;
  #failure: { cause: unknown } | undefined;

  /** `onError` is called if a write fails. Nothing is written after that. */
  constructor(write: (events: Timed<Draft>[]) => Promise<void>, onError: (error: unknown) => void) {
    this.#write = write;
    this.#onError = onError;
  }

  get failure(): { cause: unknown } | undefined {
    return this.#failure;
  }

  append(draft: Draft): void {
    if (this.#failure) return;
    const last = this.#pending.at(-1) as TimedEventDraft | undefined;
    if (
      draft.type === "agent.output.delta" &&
      last?.type === "agent.output.delta" &&
      last.data.step === draft.data.step
    ) {
      last.data = { ...last.data, text: last.data.text + draft.data.text };
      return;
    }
    this.#pending.push({ ...draft, timestamp: new Date().toISOString() } as Timed<Draft>);
    this.#writing ??= this.#flush();
  }

  /** Waits until every event is written. Check `failure` afterwards. */
  async settle(): Promise<void> {
    await this.#writing;
  }

  async #flush(): Promise<void> {
    // Lets events appended in the same tick join the first write.
    await Promise.resolve();
    try {
      while (this.#pending.length > 0) {
        const pending = this.#pending;
        this.#pending = [];
        await this.#write(pending);
      }
    } catch (error) {
      this.#failure = { cause: error };
      this.#onError(error);
    } finally {
      this.#writing = undefined;
    }
  }
}
