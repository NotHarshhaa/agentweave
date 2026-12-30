// Takes the screenshots of the README and the website:
//   npx turbo run build --filter=@agentweave/api --filter=@agentweave/dashboard
//   node apps/dashboard/scripts/screenshots.mjs
// Add names to take only those, such as "traces usage". It starts the demo API, the built dashboard
// and Google Chrome, all with free ports, and stops them again. Set CHROME if Chrome is elsewhere.
import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const output = join(root, "apps/web/public/screenshots");
const chrome =
  process.env.CHROME ??
  {
    win32: "C:/Program Files/Google/Chrome/Application/chrome.exe",
    darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  }[process.platform] ??
  "google-chrome";
const WIDTH = 1440;
const HEIGHT = 900;

/** The page of each screenshot, and what to do there first. */
const pages = ({ finished, waiting, conversation, workflowRun, evaluation }) => ({
  home: "/",
  run: [`/runs/${finished}`, openToolCall],
  approval: `/runs/${waiting}`,
  approvals: "/approvals",
  runs: "/runs",
  trace: `/runs/${finished}/trace`,
  agents: "/agents",
  builder: ["/agents/support-agent/edit", playground],
  conversation: `/conversations/${conversation}`,
  workflow: `/workflow-runs/${workflowRun}`,
  "workflow-editor": "/workflows/weekly-report/edit",
  memory: "/memories/help-center",
  evaluation: `/evaluation-runs/${evaluation}`,
  dataset: "/datasets/support-questions/edit",
  usage: "/usage",
  budgets: "/budgets",
  prices: "/prices",
  mcp: "/mcp-servers",
  organization: "/organization",
  users: "/team",
  "api-keys": "/api-keys",
  audit: "/audit-log",
});

/** Shows what went into the first tool call, and what came out. */
async function openToolCall(page) {
  await page.run(`document.querySelector("main [data-slot=collapsible-trigger]").click()`);
  await wait(500);
}

/** Runs the agent beside its editor. */
async function playground(page) {
  await page.run(`document.querySelector('[aria-label="Playground"] textarea').focus()`);
  await page.send("Input.insertText", { text: "Can I return the desk lamp from order A-1042?" });
  await page.run(`document.querySelector('[aria-label="Playground"] form').requestSubmit()`);
  await wait(3000);
}

const children = [];
function start(command, args, options = {}) {
  const child = spawn(command, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"], ...options });
  children.push(child);
  child.stderr.on("data", (data) => {
    if (command !== chrome) process.stderr.write(data);
  });
  return child;
}

/** The first line that the pattern matches. */
function lineOf(child, stream, pattern) {
  return new Promise((resolve, reject) => {
    createInterface({ input: child[stream] }).on("line", (line) => {
      const match = pattern.exec(line);
      if (match) resolve(match[0]);
    });
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`${child.spawnfile} ended with ${code}`)));
  });
}

function freePort() {
  return new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const profile = await mkdtemp(join(tmpdir(), "agentweave-screenshots-"));
try {
  const demo = start(process.execPath, ["apps/api/scripts/demo.mjs"]);
  const { port: apiPort, session, ids } = JSON.parse(await lineOf(demo, "stdout", /^\{.*\}$/));

  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const next = ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1"];
  const dashboard = start(process.execPath, [...next, "--port", String(port)], {
    cwd: join(root, "apps/dashboard"),
    env: { ...process.env, AGENTWEAVE_API_URL: `http://127.0.0.1:${apiPort}` },
  });
  await lineOf(dashboard, "stdout", /Ready/);

  const browser = start(chrome, [
    "--headless=new",
    "--remote-debugging-port=0",
    "--hide-scrollbars",
    "--no-first-run",
    `--user-data-dir=${profile}`,
    "about:blank",
  ]);
  const debuggerUrl = await lineOf(browser, "stderr", /ws:\/\/\S+/);
  const { host } = new URL(debuggerUrl);
  await mkdir(output, { recursive: true });
  const chosen = process.argv.slice(2);
  const wanted = Object.entries(pages(ids)).filter(
    ([name]) => chosen.length === 0 || chosen.includes(name),
  );
  const control = await connect(debuggerUrl);
  await Promise.all(["light", "dark"].map((theme) => capture(theme)));
  control.close();

  /** Takes all pages in one theme, in a window of its own. */
  async function capture(theme) {
    const { targetId } = await control.send("Target.createTarget", {
      url: "about:blank",
      newWindow: true,
    });
    const page = await connect(`ws://${host}/devtools/page/${targetId}`);
    await page.send("Page.enable");
    await page.send("Network.setCookie", { url, name: "agentweave_session", value: session });
    await page.send("Emulation.setDeviceMetricsOverride", {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1.5,
      mobile: false,
    });
    await page.send("Emulation.setEmulatedMedia", {
      features: [
        { name: "prefers-color-scheme", value: theme },
        { name: "prefers-reduced-motion", value: "reduce" },
      ],
    });
    for (const [name, entry] of wanted) {
      const [path, prepare] = [entry].flat();
      const loaded = page.once("Page.loadEventFired");
      await page.send("Page.navigate", { url: url + path });
      await loaded;
      await page.run("document.fonts.ready.then(() => true)");
      await wait(700);
      await prepare?.(page);
      await page.run("document.activeElement?.blur()");
      const { data } = await page.send("Page.captureScreenshot", { format: "webp", quality: 82 });
      await writeFile(join(output, `${name}-${theme}.webp`), Buffer.from(data, "base64"));
      console.log(`${name}-${theme}`);
    }
    page.close();
  }
} finally {
  const ended = children.map((child) =>
    child.exitCode === null ? new Promise((resolve) => child.once("exit", resolve)) : null,
  );
  for (const child of children) child.kill();
  await Promise.all(ended);
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

/** Speaks the Chrome DevTools Protocol with one tab. */
async function connect(address) {
  const socket = new globalThis.WebSocket(address);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let lastId = 0;
  const answers = new Map();
  const listeners = new Map();
  socket.onmessage = ({ data }) => {
    const { id, method, result, error } = JSON.parse(data);
    if (method) {
      listeners.get(method)?.();
      listeners.delete(method);
      return;
    }
    const { resolve, reject } = answers.get(id);
    answers.delete(id);
    if (error) reject(new Error(error.message));
    else resolve(result);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      answers.set(++lastId, { resolve, reject });
      socket.send(JSON.stringify({ id: lastId, method, params }));
    });
  return {
    send,
    once: (method) => new Promise((resolve) => listeners.set(method, resolve)),
    run: async (expression) => {
      const { exceptionDetails } = await send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception.description);
    },
    close: () => socket.close(),
  };
}
