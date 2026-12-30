import { describe, expect, it } from "vitest";
import { splitText } from "../src/index.js";

describe("splitText", () => {
  it("leaves short texts whole", () => {
    expect(splitText("  A short text. ")).toEqual(["A short text."]);
  });

  it("prefers to split between paragraphs, then lines, sentences and words", () => {
    expect(splitText("one two three\n\nfour five six", 20)).toEqual([
      "one two three",
      "four five six",
    ]);
    expect(splitText("One two. Three four five", 14)).toEqual(["One two.", "Three four", "five"]);
  });

  it("loses nothing, and keeps to the limit", () => {
    const text = Array.from({ length: 900 }, (_, index) => `word${index}`).join(" ");
    const passages = splitText(text, 100);
    expect(passages.join(" ")).toBe(text);
    expect(Math.max(...passages.map(({ length }) => length))).toBeLessThanOrEqual(100);
  });

  it("does not cut characters in half", () => {
    const passages = splitText("🙂".repeat(20), 5);
    expect(passages.join("")).toBe("🙂".repeat(20));
    expect(passages.every((passage) => passage.isWellFormed())).toBe(true);
  });
});
