// Draws the image that chat apps and social networks show with a link to the website.
//
//   node scripts/og-image.mjs
//
// It arranges the parts of the README's dark banner for 1200 x 630, so run it again after
// readme-images.mjs has changed that banner. The result is a file, not a route: a static export
// saves a route without ".png", and hosts then send it with a type that link previews reject.
import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const sharp = createRequire(createRequire(import.meta.url).resolve("next/package.json"))("sharp");

const lines = readFileSync(file("../../../assets/banner-dark.svg"), "utf8").trim().split("\n");
// The first four lines are the frame and its rules. The last one closes the image.
const [logo, name, ...rest] = lines.slice(4, -1);
const headline = rest.slice(0, 3);
const [triangle, builtOn, license, , ...robot] = rest.slice(3);
if (!logo.includes("rotate(45)") || !triangle.includes("65H0") || !robot.at(-1).includes("eyes"))
  throw new Error("The banner has changed. Adapt this script to it.");

const WIDTH = 1200;
const HEIGHT = 630;
const SPLIT = 680;
const FOOTER = 536;
const GAP = 12.8;

/** Scales parts of the banner and moves the point `from` to the point `to`. */
const place = (parts, scale, from, to) =>
  `<g transform="translate(${to[0]} ${to[1]}) scale(${scale}) translate(${-from[0]} ${-from[1]})">${[parts].flat().join("")}</g>`;

// The robot stands in the middle of its panel, one dot lower because of its antenna, on dots that fill the panel.
const center = [(SPLIT + WIDTH) / 2, HEIGHT / 2];
let grid = "";
for (let row = -24; row <= 24; row++) {
  for (let column = -20; column < 20; column++) {
    const x = center[0] + (column + 0.5) * GAP;
    const y = center[1] + row * GAP;
    if (x > SPLIT + 8 && x < WIDTH - 8 && y > 8 && y < HEIGHT - 8)
      grid += `M${x.toFixed(1)} ${y.toFixed(1)}h0`;
  }
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
<path fill="#000" d="M0 0h${WIDTH}v${HEIGHT}H0z"/>
<path fill="none" stroke="#333" d="M${SPLIT + 0.5} 0V${HEIGHT}M0 ${FOOTER + 0.5}H${SPLIT}"/>
${place([logo, name], 1.35, [56, 52], [56, 56])}
${place(headline, 1.08, [56, 410], [56, 496])}
${place([triangle, builtOn], 0.95, [56, 480], [56, 583])}
${place(license, 0.95, [684, 480], [SPLIT - 40, 583])}
<path stroke="#fafafa" stroke-opacity=".3" stroke-width="2" stroke-linecap="round" d="${grid}"/>
${place(robot, 1, [1010, 247.8 - GAP], center)}
</svg>`;

await sharp(Buffer.from(svg))
  .flatten({ background: "#000" })
  .png({ compressionLevel: 9, palette: true, colours: 64 })
  .toFile(file("../app/opengraph-image.png"));
