const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;
const MAX_AT_ONCE = 4;
const MAX_REMEMBERED = 10_000;

/**
 * Slows down guessing. Counts failures by email address, because all requests may come from the
 * dashboard's address, and limits how many passwords are checked at once, because each takes 64 MiB
 * of memory. Every API process counts for itself.
 */
export class SignInLimiter {
  readonly #failures = new Map<string, { count: number; until: number }>();
  #active = 0;

  /** Runs `check`, which returns null on failure. Returns "limited" if it may not run now. */
  async run<T>(key: string, check: () => Promise<T | null>): Promise<T | null | "limited"> {
    const now = Date.now();
    const known = this.#failures.get(key);
    const entry = known && known.until > now ? known : { count: 0, until: now + WINDOW_MS };
    if (entry.count >= MAX_FAILURES || this.#active >= MAX_AT_ONCE) return "limited";

    // Counted first, so that many guesses at the same time do not all get through.
    entry.count++;
    this.#failures.delete(key);
    this.#failures.set(key, entry);
    if (this.#failures.size > MAX_REMEMBERED) {
      const [oldest] = this.#failures.keys();
      this.#failures.delete(oldest!);
    }
    this.#active++;
    try {
      const result = await check();
      if (result !== null) this.#failures.delete(key);
      return result;
    } finally {
      this.#active--;
    }
  }
}
