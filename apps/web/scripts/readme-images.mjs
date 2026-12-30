// Draws the images of the repository's README in the look of the website, for light and dark pages.
//
//   node scripts/readme-images.mjs <folder with InterDisplay-Medium.ttf, Inter-Medium.ttf and Inter-Regular.ttf>
//
// The fonts are in https://github.com/rsms/inter/releases. Text becomes outlines, because GitHub
// shows images without web fonts.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { links, partById } from "../lib/architecture.ts";

const fonts = process.argv[2];
if (!fonts) throw new Error("Give the folder with the fonts.");
const assets = fileURLToPath(new URL("../../../assets/", import.meta.url));
const { default: openFont } = createRequire(import.meta.url)(
  "next/dist/compiled/@next/font/dist/fontkit",
);
const load = (name) => openFont(readFileSync(path.join(fonts, `${name}.ttf`)));
const display = load("InterDisplay-Medium");
const medium = load("Inter-Medium");
const regular = load("Inter-Regular");

const WIDTH = 1280;
const themes = {
  light: { back: "#fff", fore: "#0a0a0a", muted: "#666", line: "#d4d4d4", soft: "#fafafa" },
  dark: { back: "#000", fore: "#fafafa", muted: "#a1a1a1", line: "#333", soft: "#0a0a0a" },
};
const round = (value) => Math.round(value * 10) / 10;

/** Text as outlines. `x` is its left edge, its middle or its right edge. */
function text(value, x, y, size, fill, { font = medium, spacing = 0, align = "left" } = {}) {
  const scale = size / font.unitsPerEm;
  const { glyphs, positions } = font.layout(value);
  const steps = positions.map(({ xAdvance }) => xAdvance * scale + spacing * size);
  const width = steps.reduce((sum, step) => sum + step, 0) - spacing * size;
  let left = align === "left" ? x : align === "middle" ? x - width / 2 : x - width;
  const letters = { moveTo: "M", lineTo: "L", quadraticCurveTo: "Q", bezierCurveTo: "C" };
  let d = "";
  glyphs.forEach((glyph, index) => {
    for (const { command, args } of glyph.path.commands) {
      if (command === "closePath") d += "Z";
      else {
        const points = args.map((arg, at) =>
          round(at % 2 === 0 ? left + arg * scale : y - arg * scale),
        );
        d += letters[command] + points.join(" ");
      }
    }
    left += steps[index];
  });
  return `<path fill="${fill}" d="${d}"/>`;
}

/** Dots of one size are one line made of points, which keeps the files small. */
function dots(points, color, extra = "") {
  const bySize = Map.groupBy(points, ({ r }) => round(r));
  return [...bySize]
    .map(
      ([r, group]) =>
        `<path stroke="${color}" stroke-width="${round(r * 2)}" stroke-linecap="round"${extra} d="${group
          .map(({ x, y }) => `M${round(x)} ${round(y)}h0`)
          .join("")}"/>`,
    )
    .join("");
}

/**
 * A field of dots that grow to form a shape. In the middle `inside` gets 0, 0, and the shorter side
 * runs from -1 to 1. It answers which part of the shape a point belongs to, if any.
 */
function field({ x, y, columns, rows, gap, inside }) {
  const small = [];
  const parts = new Map();
  const scale = Math.min(columns, rows) / 2;
  const SAMPLES = 4;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      let hits = 0;
      let part;
      for (let sample = 0; sample < SAMPLES ** 2; sample++) {
        const u = column + ((sample % SAMPLES) + 0.5) / SAMPLES - columns / 2;
        const v = row + (Math.floor(sample / SAMPLES) + 0.5) / SAMPLES - rows / 2;
        const hit = inside(u / scale, v / scale);
        if (hit) {
          hits++;
          part = hit;
        }
      }
      const size = Math.round((hits / SAMPLES ** 2) * 6) / 6;
      const dot = { x: x + (column + 0.5) * gap, y: y + (row + 0.5) * gap };
      if (size === 0) small.push({ ...dot, r: gap * 0.08 });
      else {
        if (!parts.has(part)) parts.set(part, []);
        parts.get(part).push({ ...dot, r: gap * (0.1 + size * 0.32) });
      }
    }
  }
  return { small, parts };
}

const inRect = (x, y, left, top, width, height) =>
  x >= left && x <= left + width && y >= top && y <= top + height;

function robot(x, y) {
  if (inRect(x, y, -0.67, -0.47, 1.34, 1.08) && !inRect(x, y, -0.58, -0.38, 1.16, 0.9))
    return "body";
  if (inRect(x, y, -0.05, -0.72, 0.1, 0.28) || Math.hypot(x, y + 0.78) < 0.12) return "body";
  if (inRect(x, y, -0.84, -0.1, 0.13, 0.34) || inRect(x, y, 0.71, -0.1, 0.13, 0.34)) return "body";
  if (inRect(x, y, -0.39, -0.2, 0.22, 0.28) || inRect(x, y, 0.17, -0.2, 0.22, 0.28)) return "eyes";
  const angle = Math.atan2(y - 0.08, x) / Math.PI;
  if (Math.abs(Math.hypot(x, y - 0.08) - 0.3) < 0.045 && angle > 0.2 && angle < 0.8) return "body";
}

const LOGO =
  "M-25 -40h18v42h-18zM-25 30h18v10h-18zM7 -40h18v10h-18zM7 -2h18v42h-18zM-40 -25h10v18h-10zM-2 -25h42v18h-42zM-40 7h42v18h-42zM30 7h10v18h-10z";
const logo = (x, y, size, { fore, back }) =>
  `<g transform="translate(${x} ${y}) scale(${size / 160})"><path fill="${fore}" d="M0 0h160v160H0z"/><path transform="translate(80 80) rotate(45)" fill="${back}" d="${LOGO}"/></g>`;
/** The mark of Vercel, unchanged. */
const vercel = (x, y, width, fill) =>
  `<path transform="translate(${x} ${y}) scale(${width / 76})" fill="${fill}" d="M37.5274 0L75.0548 65H0L37.5274 0Z"/>`;
const rect = (x, y, width, height, fill, stroke, extra = "") =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ""}${extra}/>`;
const line = (d, stroke) => `<path fill="none" stroke="${stroke}" d="${d}"/>`;

/** Writes an image for each theme. Animations only play for people who do not prefer less motion. */
function image(name, title, height, draw, css = "") {
  for (const [theme, colors] of Object.entries(themes)) {
    const style = css ? `<style>@media (prefers-reduced-motion:no-preference){${css}}</style>` : "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}" fill="none" role="img" aria-labelledby="title">
<title id="title">${title}</title>
${style}${rect(0.5, 0.5, WIDTH - 1, height - 1, colors.back, colors.line)}
${draw(colors)}
</svg>
`;
    writeFileSync(path.join(assets, `${name}-${theme}.svg`), svg);
    console.log(`${name}-${theme}.svg`, `${Math.round(svg.length / 1024)} KB`);
  }
}

// The banner at the top.
image(
  "banner",
  "AgentWeave: build and run AI agents in TypeScript",
  520,
  (colors) => {
    const { fore, muted, line: edge } = colors;
    const { small, parts } = field({
      x: 754,
      y: 11,
      columns: 40,
      rows: 39,
      gap: 12.8,
      inside: robot,
    });
    return [
      line("M740.5 0V520M0 440.5H740", edge),
      logo(56, 52, 44, colors),
      text("AgentWeave", 116, 84, 30, fore, { spacing: -0.02 }),
      ...["Build and run", "AI agents", "in TypeScript"].map((words, index) =>
        text(words, 52, 210 + index * 88, 94, fore, { font: display, spacing: -0.045 }),
      ),
      vercel(56, 470, 24, fore),
      text("Built on the Vercel AI SDK", 94, 489, 24, fore),
      text("Open source, MIT", 684, 489, 24, muted, { font: regular, align: "right" }),
      `<g opacity=".3">${dots(small, fore)}</g>`,
      dots(parts.get("body"), fore),
      `<g class="eyes">${dots(parts.get("eyes"), fore)}</g>`,
    ].join("\n");
  },
  ".eyes{animation:blink 5s infinite;transform-origin:0 245px}@keyframes blink{0%,94%,100%{transform:none}97%{transform:scaleY(.12)}}",
);

/** A wide strip with a title on the left and a drawing on the right. */
function strip(name, title, subtitle, draw, css) {
  image(
    name,
    `${title}. ${subtitle}`,
    240,
    (colors) =>
      [
        line("M860.5 0V240", colors.line),
        text(title, 53, 122, 66, colors.fore, { font: display, spacing: -0.04 }),
        text(subtitle, 56, 174, 26, colors.muted, { font: regular }),
        draw(colors),
      ].join("\n"),
    css,
  );
}
/** The dots to the right of a strip's title: 32 by 18, with 13 pixels between them. */
const stripField = (inside) =>
  field({
    x: 862,
    y: 3,
    columns: 32,
    rows: 18,
    gap: 13,
    inside: (x, y) => inside(x * 9 + 16, y * 9 + 9),
  });
const backdrop = (small, fore) => `<g opacity=".3">${dots(small, fore)}</g>`;
const PULSE = "@keyframes pulse{0%,60%,100%{opacity:1}30%{opacity:.2}}";

strip(
  "getting-started",
  "Getting started",
  "From a clone to your first agent in three steps.",
  ({ fore }) => {
    // A prompt with a cursor that blinks.
    const { small, parts } = stripField((x, y) => {
      if (x > 6 && x < 13 && Math.abs(x - 11.5 + Math.abs(y - 9)) < 1.4 && Math.abs(y - 9) < 5)
        return "sign";
      if (inRect(x, y, 15, 12, 9, 2)) return "cursor";
    });
    return `${backdrop(small, fore)}${dots(parts.get("sign"), fore)}<g class="cursor">${dots(parts.get("cursor"), fore)}</g>`;
  },
  ".cursor{animation:cursor 1.2s steps(1) infinite}@keyframes cursor{50%{opacity:.15}}",
);

strip(
  "ai-sdk",
  "Built on the Vercel AI SDK",
  "It talks to the models. AgentWeave runs the agents.",
  ({ fore, back }) => {
    const { small, parts } = stripField((x, y) => {
      const distance = Math.hypot(x - 16, y - 9);
      for (const ring of [1, 2, 3]) if (Math.abs(distance - 4 - ring * 3.6) < 0.7) return ring;
    });
    const rings = [1, 2, 3].map(
      (ring) =>
        `<g class="pulse" style="animation-delay:${ring * 0.4}s">${dots(parts.get(ring), back)}</g>`,
    );
    return [
      rect(860, 0, 420, 240, fore),
      `<g opacity=".25">${dots(small, back)}</g><g opacity=".65">${rings.join("")}</g>`,
      rect(1006, 62, 128, 116, fore),
      vercel(1022, 79, 96, back),
    ].join("\n");
  },
  `.pulse{animation:pulse 3s infinite}${PULSE}`,
);

strip(
  "capabilities",
  "Core capabilities",
  "What an agent needs, from tools to budgets.",
  ({ fore }) => {
    const layers = [3, 5, 5, 2].map((count, layer) =>
      Array.from({ length: count }, (_, index) => ({
        x: 5 + layer * 7.3,
        y: 9 + (index - (count - 1) / 2) * 3.5,
      })),
    );
    const { small, parts } = stripField((x, y) => {
      for (const [layer, nodes] of layers.entries()) {
        if (nodes.some((node) => Math.hypot(x - node.x, y - node.y) < 1.5)) return layer + 1;
      }
    });
    const edges = layers
      .slice(1)
      .flatMap((nodes, layer) =>
        layers[layer].flatMap((from) =>
          nodes.map(
            (to) =>
              `M${round(862 + from.x * 13)} ${round(3 + from.y * 13)}L${round(862 + to.x * 13)} ${round(3 + to.y * 13)}`,
          ),
        ),
      );
    const signals = layers.map(
      (_, layer) =>
        `<g class="pulse" style="animation-delay:${layer * 0.35}s">${dots(parts.get(layer + 1), fore)}</g>`,
    );
    return `${backdrop(small, fore)}<path stroke="${fore}" stroke-opacity=".35" stroke-width="2" stroke-dasharray="0 7" stroke-linecap="round" d="${edges.join("")}"/>${signals.join("")}`;
  },
  `.pulse{animation:pulse 3s infinite}${PULSE}`,
);

strip(
  "dashboard",
  "Dashboard",
  "Watch every step live, and have the last word.",
  ({ fore }) => {
    const heights = [4, 7, 5, 9, 8, 12, 10, 14];
    const { small, parts } = stripField((x, y) => {
      const bar = Math.floor((x - 2) / 3.6);
      if (bar in heights && (x - 2) % 3.6 < 2.9 && y < 16.5 && y > 16.5 - heights[bar])
        return bar + 1;
    });
    const bars = heights.map(
      (_, bar) =>
        `<g class="pulse" style="animation-delay:${round(bar * 0.2)}s">${dots(parts.get(bar + 1), fore)}</g>`,
    );
    return backdrop(small, fore) + bars.join("");
  },
  `.pulse{animation:pulse 3.6s infinite}${PULSE}`,
);

strip(
  "roadmap",
  "Roadmap",
  "What is built, and what comes next.",
  ({ fore }) => {
    // One stair for each point of the roadmap. The last one is still to come.
    const { small, parts } = stripField((x, y) => {
      const stair = Math.floor((x - 1) / 5);
      if (stair < 0 || stair > 5 || (x - 1) % 5 > 4.2) return;
      const top = 14 - stair * 2.4;
      if (y < top || y > 17) return;
      if (stair < 5) return "built";
      return x - 26 < 1 || x - 26 > 3.2 || y < top + 1 || y > 16 ? "next" : undefined;
    });
    return `${backdrop(small, fore)}${dots(parts.get("built"), fore)}<g class="pulse">${dots(parts.get("next"), fore)}</g>`;
  },
  `.pulse{animation:pulse 2.4s infinite}${PULSE}`,
);

// A run that moves to another worker. Without animations it shows the moment after the crash.
{
  const steps = ["Plan", "Search", "Read", "Calculate", "Write", "Check"];
  const [columns, rows, gap] = [6, 6, 26];
  const cell = (WIDTH - 1) / 6;
  const SECONDS = 14;
  const share = (seconds) => round((seconds / SECONDS) * 100);
  // When each step fills. The third starts, is lost, and is done again by worker B.
  const fills = [
    [0.5, 1.7],
    [1.8, 3],
    [6.2, 7.4],
    [7.5, 8.7],
    [8.8, 10],
    [10.1, 11.3],
  ];
  const [crash, takeover, end] = [4, 6, 13.6];
  const show = (name, from, to = end) =>
    `@keyframes ${name}{0%,${share(from)}%{opacity:0}${share(from + 0.05)}%,${share(to)}%{opacity:1}${share(to + 0.05)}%,100%{opacity:0}}`;
  const css = [
    ".a,.b,.k{opacity:0}",
    "*{animation-duration:14s;animation-iteration-count:infinite;animation-timing-function:linear}",
    `.a{animation-name:a}@keyframes a{0%,${share(crash)}%{opacity:1}${share(crash + 0.05)}%,100%{opacity:0}}`,
    `.k{animation-name:k}${show("k", crash, takeover)}`,
    `.b{animation-name:b}${show("b", takeover, 13.95)}`,
    ...fills.map(([from, to], step) => {
      const window = (start, stop) =>
        `${share(start)}%{opacity:0}${share(start + 0.05)}%,${share(stop)}%{opacity:1}${share(stop + 0.05)}%{opacity:0}`;
      const first = step === 2 ? window(3, crash) : "";
      return `.r${step}{animation-name:r${step}}@keyframes r${step}{0%{opacity:0}${first}${window(from, to)}100%{opacity:0}}`;
    }),
    ...fills.map(
      ([, to], step) => `.s${step}{opacity:0;animation-name:s${step}}${show(`s${step}`, to)}`,
    ),
    ...fills.flatMap(([from, to], step) =>
      Array.from({ length: rows }, (_, row) => {
        const at = from + ((to - from) * row) / rows;
        const lost = step === 2 && row < 4;
        if (!lost)
          return `.f${step}${row}{opacity:0;animation-name:f${step}${row}}${show(`f${step}${row}`, at)}`;
        const first = 3.1 + row * 0.2;
        return `.f${step}${row}{opacity:0;animation-name:f${step}${row}}@keyframes f${step}${row}{0%,${share(first)}%{opacity:0}${share(first + 0.05)}%,${share(crash)}%{opacity:1}${share(crash + 0.05)}%,${share(at)}%{opacity:0}${share(at + 0.05)}%,${share(end)}%{opacity:1}${share(end + 0.05)}%,100%{opacity:0}}`;
      }),
    ),
  ].join("");
  image(
    "crash-recovery",
    "Runs that survive a crash: worker A dies during the third of six steps, and worker B continues from there",
    470,
    ({ fore, back, muted, line: edge, soft }) => {
      const half = WIDTH / 2;
      const worker = (name, state, x, active) =>
        `${rect(x, 120, half, 72, active ? fore : back)}${text(name, x + 28, 165, 26, active ? back : fore)}${text(state, x + half - 28, 164, 22, active ? back : muted, { font: regular, align: "right" })}`;
      const hatch = Array.from({ length: 73 }, (_, index) => `M${index * 9 - 8} 191l71 -71`).join(
        "",
      );
      const killed = `${rect(0, 120, half, 72, back)}<g clip-path="url(#a)"><path stroke="${muted}" stroke-opacity=".6" d="${hatch}"/></g>${rect(18, 134, 142, 44, back)}${text("Worker A", 28, 165, 26, fore)}<path stroke="${fore}" stroke-width="2" d="M26 157H140"/>${rect(half - 108, 134, 90, 44, back)}${text("Killed", half - 28, 164, 22, fore, { font: regular, align: "right" })}`;
      const drawing = [
        `<clipPath id="a"><path d="M0 120h${half}v72H0z"/></clipPath>`,
        text("Runs that survive a crash", 27, 78, 52, fore, { font: display, spacing: -0.04 }),
        text("Every finished step is saved.", WIDTH - 28, 76, 24, muted, {
          font: regular,
          align: "right",
        }),
        worker("Worker A", "Ready", 0, false),
        worker("Worker B", "Ready", half, false),
        `<g class="a" opacity="0">${worker("Worker A", "At work", 0, true)}</g>`,
        `<g class="k">${killed}${rect(WIDTH - 180, 134, 170, 44, back)}${text("Taking over", WIDTH - 28, 164, 22, fore, { font: regular, align: "right" })}</g>`,
        `<g class="b" opacity="0">${worker("Worker B", "At work", half, true)}</g>`,
        rect(0, 192, WIDTH, 278, soft),
      ];
      steps.forEach((label, step) => {
        const left = step * cell;
        const top = 252;
        drawing.push(text(label, left + 28, 234, 24, fore));
        const at = (row) =>
          Array.from({ length: columns }, (_, column) => ({
            x: left + 40 + column * gap,
            y: top + (rows - 1 - row) * gap + 16,
          }));
        drawing.push(
          `<g opacity=".35">${dots(
            Array.from({ length: rows }, (_, row) => at(row))
              .flat()
              .map((dot) => ({ ...dot, r: 2.4 })),
            fore,
          )}</g>`,
        );
        for (let row = 0; row < rows; row++) {
          const still = step < 2 ? "" : ' opacity="0"';
          drawing.push(
            `<g class="f${step}${row}"${still}>${dots(
              at(row).map((dot) => ({ ...dot, r: 9.6 })),
              fore,
            )}</g>`,
          );
        }
        drawing.push(
          text("Waiting", left + 28, 440, 20, muted, { font: regular }),
          `<g class="r${step}" opacity="0">${rect(left + 20, 418, 100, 30, soft)}${text("Running", left + 28, 440, 20, fore, { font: regular })}</g>`,
          `<g class="s${step}"${step < 2 ? "" : ' opacity="0"'}>${rect(left + 20, 418, 100, 30, soft)}${text("Saved", left + 28, 440, 20, fore)}</g>`,
        );
      });
      drawing.push(
        line("M0 119.5H1280M0 192.5H1280M640.5 120V192", edge),
        line(
          steps
            .slice(1)
            .map((_, index) => `M${Math.round((index + 1) * cell) + 0.5} 193V470`)
            .join(""),
          edge,
        ),
        line("M.5 .5H1279.5V469.5H.5z", edge),
      );
      return drawing.join("\n");
    },
    css,
  );
}

// The architecture, with the same parts and connections as the map on the website.
{
  const tiles = {
    users: [40, 40, 1200],
    dashboard: [76, 204, 200],
    agents: [308, 204, 200],
    workflows: [540, 204, 200],
    registry: [772, 204, 200],
    governance: [1004, 204, 200],
    api: [76, 316, 1128],
    runtime: [76, 536, 200],
    orchestration: [308, 536, 200],
    workers: [540, 536, 200],
    tools: [772, 536, 200],
    mcp: [1004, 536, 200],
    telemetry: [76, 724, 200],
    postgres: [308, 724, 416],
    storage: [740, 724, 208],
    models: [1012, 724, 228],
  };
  const labels = {
    dashboard: ["Next.js", "dashboard"],
    agents: ["Agent", "management"],
    workflows: ["Workflow", "management"],
    registry: ["Tool and MCP", "registry"],
    governance: ["Security and", "governance"],
    orchestration: ["Agent", "orchestration"],
  };
  const TILE = 76;
  const routes = {
    "users dashboard": "M176 116V194",
    "dashboard api": "M176 280V306",
    "api agents": "M408 316V290",
    "api workflows": "M640 316V290",
    "api registry": "M872 316V290",
    "api governance": "M1104 316V290",
    "api runtime": "M176 392V526",
    "runtime orchestration": "M276 574H298",
    "orchestration workers": "M508 574H530",
    "workers tools": "M740 574H762",
    "tools mcp": "M972 574H994",
    "runtime models": "M240 536V512H1222V714",
    "mcp models": "M1104 612V714",
    "api postgres": "M524 392V714",
    "runtime postgres": "M230 612V662H370V714",
    "workers postgres": "M640 612V714",
    "runtime telemetry": "M120 612V714",
    "api storage": "M756 392V714",
  };
  const expected = links.map((link) => link.join(" ")).sort();
  if (expected.join() !== Object.keys(routes).sort().join()) {
    throw new Error("The connections differ from those in lib/architecture.ts.");
  }
  const mainPath = ["users dashboard", "dashboard api", "api runtime"];
  /** A triangle at the end of a route, pointing the way it goes. */
  const arrow = (route, fill) => {
    const [, axis, value] = route.match(/([HV])(\d+)$/);
    const numbers = [...route.matchAll(/([MHV])(\d+)(?: (\d+))?/g)];
    let [x, y, fromX, fromY] = [0, 0, 0, 0];
    for (const [, letter, first, second] of numbers) {
      [fromX, fromY] = [x, y];
      if (letter === "M") [x, y] = [Number(first), Number(second)];
      else if (letter === "H") x = Number(first);
      else y = Number(first);
    }
    if (axis === "H") {
      const way = Math.sign(Number(value) - fromX);
      return `<path fill="${fill}" d="M${x + way * 9} ${y}l${-way * 11} -7v14z"/>`;
    }
    const way = Math.sign(Number(value) - fromY);
    return `<path fill="${fill}" d="M${x} ${y + way * 9}l-7 ${-way * 11}h14z"/>`;
  };
  image(
    "architecture",
    "AgentWeave planned architecture: control plane, execution plane, data and infrastructure",
    876,
    ({ fore, back, muted, line: edge, soft }) => {
      const drawing = [
        rect(40.5, 148.5, 1199, 268, soft, edge),
        rect(40.5, 460.5, 1199, 176, soft, edge),
        rect(40.5, 680.5, 943, 164, soft, edge),
      ];
      for (const [name, route] of Object.entries(routes)) {
        const main = mainPath.includes(name);
        drawing.push(
          `<path class="flow" stroke="${main ? fore : muted}" stroke-width="${main ? 5 : 3.4}" stroke-linecap="round" stroke-dasharray="0 9" d="${route}"/>`,
          arrow(route, main ? fore : muted),
        );
      }
      const title = { font: medium, spacing: 0.06 };
      const planes = [
        ["CONTROL PLANE", 308, 184],
        ["EXECUTION PLANE", 308, 494],
        ["DATA AND INFRASTRUCTURE", 308, 830],
      ];
      for (const [name, x, y] of planes) drawing.push(text(name, x, y, 17, fore, title));
      for (const [id, [x, y, width]] of Object.entries(tiles)) {
        const { label, planned } = partById.get(id);
        const inverse = id === "api" || id === "runtime";
        const rows = labels[id] ?? [label];
        drawing.push(
          rect(
            x + 0.5,
            y + 0.5,
            width - 1,
            TILE - 1,
            inverse ? fore : back,
            fore,
            planned ? ' stroke-dasharray="5 5"' : "",
          ),
          ...rows.map((row, index) =>
            text(
              row,
              x + 20,
              y + 45 + (index - (rows.length - 1) / 2) * 24,
              20,
              inverse ? back : fore,
            ),
          ),
        );
        if (planned)
          drawing.push(text("Planned", x + width - 10, y + 20, 13, muted, { align: "right" }));
      }
      return drawing.join("\n");
    },
    ".flow{animation:flow 1s linear infinite}@keyframes flow{to{stroke-dashoffset:-9}}",
  );
}

// The name in dots, for the end of the README.
{
  const SIZE = 100;
  const scale = SIZE / display.unitsPerEm;
  const { glyphs, positions } = display.layout("AgentWeave");
  const outlines = [];
  let left = 0;
  glyphs.forEach((glyph, index) => {
    let points = [];
    const place = (x, y) => [left + x * scale, -y * scale];
    for (const { command, args } of glyph.path.commands) {
      if (command === "closePath") outlines.push(points);
      else if (command === "moveTo") points = [place(...args)];
      else if (command === "lineTo") points.push(place(...args));
      else {
        const curve = [points.at(-1)];
        for (let at = 0; at < args.length; at += 2) curve.push(place(args[at], args[at + 1]));
        for (let step = 1; step <= 6; step++) points.push(along(curve, step / 6));
      }
    }
    left += positions[index].xAdvance * scale - 2;
  });
  const middle = (left + 2) / 2;
  /** Counts how often the outlines wind around a point. */
  const winds = (x, y) => {
    let count = 0;
    for (const outline of outlines) {
      outline.forEach(([x1, y1], index) => {
        const [x2, y2] = outline[(index + 1) % outline.length];
        if (y1 <= y === y2 <= y) return;
        if (x1 + ((y - y1) / (y2 - y1)) * (x2 - x1) > x) count += y1 < y2 ? 1 : -1;
      });
    }
    return count !== 0;
  };
  image("footer", "AgentWeave", 300, ({ fore }) => {
    const { small, parts } = field({
      x: 5,
      y: 6,
      columns: 141,
      rows: 32,
      gap: 9,
      inside: (x, y) =>
        winds((x * 16) / 0.243 + middle, (y * 16) / 0.243 - 26) ? "word" : undefined,
    });
    return backdrop(small, fore) + dots(parts.get("word"), fore);
  });
}

/** A point on a curve with any number of control points. */
function along(points, at) {
  if (points.length === 1) return points[0];
  return along(
    points
      .slice(1)
      .map(([x, y], index) => [
        points[index][0] + (x - points[index][0]) * at,
        points[index][1] + (y - points[index][1]) * at,
      ]),
    at,
  );
}
