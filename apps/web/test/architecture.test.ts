import { expect, it } from "vitest";
import { lineBetween, links, partById, parts, tour } from "../lib/architecture";

it("connects only parts that exist, and every one of them", () => {
  const connected = new Set(links.flat());
  expect([...connected].every((id) => partById.has(id))).toBe(true);
  expect(connected.size).toBe(parts.length);
});

it("follows existing connections on the tour", () => {
  const known = new Set(links.map((link) => link.join(" ")));
  for (let stop = 1; stop < tour.length; stop++) {
    expect(known).toContain(`${tour[stop - 1]} ${tour[stop]}`);
  }
});

it("draws straight lines between boxes that face each other", () => {
  const wide = { x: 0, y: 0, width: 100, height: 10 };
  expect(lineBetween(wide, { x: 60, y: 50, width: 20, height: 10 })).toEqual({
    x1: 70,
    y1: 5,
    x2: 70,
    y2: 55,
  });
});
