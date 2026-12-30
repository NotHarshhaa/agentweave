import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { currentSection, sections } from "../lib/sections";

const tops = [
  { id: "one", top: -500 },
  { id: "two", top: 100 },
  { id: "three", top: 900 },
];

it("finds the section that is being read", () => {
  expect(currentSection(tops, 300, false)).toBe("two");
  expect(currentSection(tops, 0, false)).toBe("one");
  expect(currentSection(tops, -600, false)).toBeNull();
  expect(currentSection(tops, 300, true)).toBe("three");
  expect(currentSection([], 300, true)).toBeNull();
});

it("links to the sections of the page, in their order", () => {
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const ids = [...page.matchAll(/<Section\s+id="([^"]+)"/g)].map(([, id]) => id);
  expect(sections.map(({ id }) => id)).toEqual(ids);
});
