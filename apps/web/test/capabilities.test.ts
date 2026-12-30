import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { capabilities } from "../lib/capabilities";

it("shows as many capabilities as the README lists", () => {
  const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
  expect(capabilities).toHaveLength([...readme.matchAll(/^\| \d+ +\| \*\*/gm)].length);
});

it("does not name anything twice in a capability", () => {
  for (const { built, planned } of capabilities) {
    const items = [...built, ...planned];
    expect(new Set(items).size).toBe(items.length);
  }
});
