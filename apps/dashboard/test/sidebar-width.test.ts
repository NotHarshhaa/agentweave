import { expect, test } from "vitest";
import {
  clampWidth,
  DEFAULT_WIDTH,
  MAX_WIDTH,
  MIN_WIDTH,
  parseWidth,
  widthAt,
} from "../lib/sidebar-width";

test("keeps the width within its limits", () => {
  expect(clampWidth(10)).toBe(MIN_WIDTH);
  expect(clampWidth(300.4)).toBe(300);
  expect(clampWidth(9999)).toBe(MAX_WIDTH);
});

test("ignores a cookie that holds no width", () => {
  expect(parseWidth("320")).toBe(320);
  expect(parseWidth(undefined)).toBe(DEFAULT_WIDTH);
  expect(parseWidth("")).toBe(DEFAULT_WIDTH);
  expect(parseWidth("1px; color: red")).toBe(DEFAULT_WIDTH);
  expect(parseWidth("Infinity")).toBe(DEFAULT_WIDTH);
});

test("collapses to icons when dragged far to the left", () => {
  expect(widthAt(40)).toBeNull();
  expect(widthAt(150)).toBe(MIN_WIDTH);
  expect(widthAt(333)).toBe(333);
});
