import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { sdkParts } from "../lib/ai-sdk";

const root = fileURLToPath(new URL("../../../", import.meta.url));

it.each(sdkParts)("shows $name where the source really uses it", ({ name, from, source }) => {
  const file = readFileSync(root + source, "utf8");
  expect(file).toMatch(new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from "${from}"`));
  expect(file).toContain(`${name}({`);
});
