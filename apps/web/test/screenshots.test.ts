import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { screenshotPath, screenshots } from "../lib/screenshots";

const themes = ["light", "dark"] as const;
const folder = new URL("../public/", import.meta.url);

it("has an image of every screenshot in both themes, and no others", () => {
  const paths = screenshots.flatMap(({ id }) => themes.map((theme) => screenshotPath(id, theme)));
  for (const path of paths) expect(existsSync(new URL(`.${path}`, folder)), path).toBe(true);
  expect(readdirSync(new URL("screenshots", folder))).toHaveLength(paths.length);
});

it("shows every screenshot in the README", () => {
  const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
  for (const { id } of screenshots) {
    for (const theme of themes) {
      expect(readme).toContain(`apps/web/public${screenshotPath(id, theme)}`);
    }
  }
});
