/** An async iterable that is filled from elsewhere. Supports one reader. */
export class AsyncQueue<T> implements AsyncIterable<T> {
  #items: T[] = [];
  #ended = false;
  #error: { cause: unknown } | undefined;
  #wake: (() => void) | undefined;

  push(...items: T[]): void {
    this.#items.push(...items);
    this.#wake?.();
  }

  /** Ends iteration once the remaining items are read, by throwing if an error is given. */
  end(error?: { cause: unknown }): void {
    this.#ended = true;
    this.#error = error;
    this.#wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<T, void, undefined> {
    while (true) {
      const items = this.#items;
      this.#items = [];
      yield* items;
      if (this.#items.length > 0) continue;
      if (this.#error) throw this.#error.cause;
      if (this.#ended) return;
      await new Promise<void>((resolve) => (this.#wake = resolve));
    }
  }
}
