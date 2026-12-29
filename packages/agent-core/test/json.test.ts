import { describe, expect, it } from "vitest";
import { toJsonValue } from "../src/index.js";

describe("toJsonValue", () => {
  it("converts values the way JSON does", () => {
    const date = new Date(0);
    expect(toJsonValue({ date, missing: undefined, list: [undefined, 1] })).toEqual({
      date: date.toISOString(),
      list: [null, 1],
    });
    expect(toJsonValue(undefined)).toBeNull();
  });

  it("replaces characters PostgreSQL cannot store", () => {
    expect(toJsonValue({ "a\0": ["b\0", "\ud83d", "😀"] })).toEqual({
      "a\ufffd": ["b\ufffd", "\ufffd", "😀"],
    });
  });

  it("throws for values JSON cannot represent", () => {
    expect(() => toJsonValue(1n)).toThrow(TypeError);
  });
});
