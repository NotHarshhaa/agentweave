import { describe, expect, it } from "vitest";
import { buildHistory, MAX_HISTORY_CHARACTERS, MAX_HISTORY_TURNS } from "../src/index.js";

const turn = (prompt: string, output: string | null, status = "completed" as const) => ({
  prompt,
  output,
  status,
});

describe("buildHistory", () => {
  it("alternates messages and answers, oldest first", () => {
    expect(buildHistory([turn("a", "b"), turn("c", "d")])).toEqual([
      { role: "user", text: "a" },
      { role: "assistant", text: "b" },
      { role: "user", text: "c" },
      { role: "assistant", text: "d" },
    ]);
  });

  it("leaves out turns without an answer", () => {
    const failed = { prompt: "x", output: null, status: "failed" as const };
    expect(buildHistory([failed, turn("empty", ""), turn("a", "b")])).toHaveLength(2);
  });

  it("keeps the latest turns that fit", () => {
    const long = "x".repeat(MAX_HISTORY_CHARACTERS / 2);
    const history = buildHistory([turn("old", long), turn("newer", "ok"), turn("new", long)]);
    expect(history.map(({ text }) => text)).toEqual(["newer", "ok", "new", long]);

    const many = Array.from({ length: 80 }, (_, index) => turn(`q${index}`, "a"));
    expect(buildHistory(many)).toHaveLength(2 * MAX_HISTORY_TURNS);
    expect(buildHistory(many).at(-2)?.text).toBe("q79");
  });
});
