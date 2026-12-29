import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import type { ExecutionEvent } from "@agentweave/agent-core";
import { DurableRuntime } from "@agentweave/agent-runtime";
import { connectWorkflow } from "@agentweave/agent-runtime/workflow";
import { connectDatabase, PostgresExecutionStore } from "@agentweave/database";
import { migrateDatabase } from "@workflow/world-postgres";
import pg from "pg";
import { expectedText, startHarness } from "./harness.ts";
import type { Harness, Moment } from "./harness.ts";
import { providers, tools } from "./registries.ts";

/**
 * Kills the worker at a chosen moment, and checks that the run finishes anyway with the expected
 * history and side effects. Each scenario has its own database, so they run at the same time.
 *
 * This script is an application: it uses DurableRuntime and is not built with Nitro.
 */
interface Scenario {
  name: string;
  killAt?: Moment;
  /** Freeze the worker for longer than its lock lasts instead of killing it. */
  freeze?: boolean;
  /** A second worker is already running and takes over. Otherwise the killed one is restarted. */
  standby?: boolean;
  /** Whether the agent's tool says that it can be repeated. */
  retry?: boolean;
  /** What the tool did, in order. */
  effects: string[];
  /** 4 means that no model call was repeated. */
  modelCalls: number;
  /** How the call that was interrupted ended, and how often it was started. */
  interrupted?: { status: string; attempts: number };
}

const all = ["one", "two", "three"];
const twice = ["one", "two", "two", "three"];
const reported = { status: "failed", attempts: 2 };
const repeated = { status: "completed", attempts: 2 };
const scenarios: Scenario[] = [
  { name: "no crash", effects: all, modelCalls: 4 },
  { name: "killed during a model call", killAt: "model:3", effects: all, modelCalls: 5 },
  {
    name: "killed before a tool's effect",
    killAt: "before:two",
    effects: ["one", "three"],
    modelCalls: 4,
    interrupted: reported,
  },
  {
    name: "killed after a tool's effect",
    killAt: "effect:two",
    effects: all,
    modelCalls: 4,
    interrupted: reported,
  },
  {
    name: "killed before a repeatable tool's effect",
    killAt: "before:two",
    retry: true,
    effects: all,
    modelCalls: 4,
    interrupted: repeated,
  },
  {
    name: "killed after a repeatable tool's effect",
    killAt: "effect:two",
    retry: true,
    effects: twice,
    modelCalls: 4,
    interrupted: repeated,
  },
  {
    name: "killed, a second worker takes over",
    killAt: "before:two",
    standby: true,
    retry: true,
    effects: all,
    modelCalls: 4,
    interrupted: repeated,
  },
  {
    name: "frozen, a second worker takes over",
    killAt: "effect:two",
    freeze: true,
    standby: true,
    effects: all,
    modelCalls: 4,
    interrupted: reported,
  },
];
// Recovery has two paths, and the slower one takes over a minute.
const WAIT_MS = 150_000;
const FREEZE_MS = 60_000;

const root = fileURLToPath(new URL("..", import.meta.url));
const adminUrl = process.env.DATABASE_URL;
if (!adminUrl) throw new Error("Set DATABASE_URL to a server where databases can be created.");

const children = new Set<ChildProcess>();
process.on("exit", () => children.forEach((child) => child.kill("SIGKILL")));

if (!process.argv.includes("--no-build")) await build();
const results = await Promise.all(scenarios.map(run));
console.table(results.map(({ problems: _, ...row }) => row));
for (const { scenario, problems } of results) {
  for (const problem of problems) console.error(`${scenario}: ${problem}`);
}
process.exit(results.every(({ problems }) => problems.length === 0) ? 0 : 1);

async function run(scenario: Scenario, index: number) {
  const name = `agentweave_crash_test_${index}`;
  await admin(`drop database if exists ${name} with (force)`);
  await admin(`create database ${name}`);
  const url = new URL(adminUrl!);
  url.pathname = `/${name}`;

  let interruptedAt = 0;
  let onInterrupted = () => {};
  const interrupted = new Promise<void>((resolve) => (onInterrupted = resolve));
  const workers: ChildProcess[] = [];
  const harness = await startHarness(
    scenario.killAt,
    (pid) => {
      const mark = () => {
        interruptedAt = Date.now();
        onInterrupted();
      };
      if (scenario.freeze) return mark();
      const victim = workers.find((child) => child.pid === pid) ?? workers[0]!;
      victim.once("exit", mark);
      victim.kill("SIGKILL");
    },
    scenario.freeze ? FREEZE_MS : 0,
  );

  const database = connectDatabase(url.href);
  const queue = connectWorkflow(url.href);
  const problems: string[] = [];
  const row = { scenario: scenario.name, outcome: "", "recovery (s)": "-" };
  try {
    await database.migrate();
    await migrateDatabase(url.href);
    workers.push(await startWorker(url.href, harness));
    if (scenario.standby) workers.push(await startWorker(url.href, harness));

    const store = new PostgresExecutionStore(database.db);
    const runtime = new DurableRuntime({ store, providers, tools, startRun: queue.startRun });
    const id = await runtime.start({
      agent: {
        id: "crash-test",
        name: "Crash test",
        model: { provider: "openai-compatible", modelId: "fake" },
        instructions: "Record the items.",
        tools: [scenario.retry ? "record_retry" : "record"],
      },
      input: { prompt: "Record one, two and three." },
    });
    // As if this process had not learned that the run started. It must not run twice.
    await queue.startRun(id);

    if (scenario.killAt) {
      await withTimeout(interrupted, 30_000, `never reached ${scenario.killAt}`);
      if (!scenario.standby) workers.push(await startWorker(url.href, harness));
    }
    const ended = async () => (await store.getExecution(id))?.completedAt != null;
    await until(ended, WAIT_MS).catch(() => problems.push("did not finish"));
    const endedAt = Date.now();
    if (scenario.freeze) {
      // The frozen worker wakes up and tries to report a result that is no longer wanted.
      await sleep(Math.max(0, interruptedAt + FREEZE_MS + 5_000 - endedAt));
    }

    const execution = (await store.getExecution(id))!;
    const calls = await store.listToolInvocations(id);
    row.outcome = execution.status + (execution.error ? ` (${execution.error.code})` : "");
    if (interruptedAt) row["recovery (s)"] = ((endedAt - interruptedAt) / 1000).toFixed(1);
    const expect = (what: string, actual: unknown, expected: unknown) => {
      if (isDeepStrictEqual(actual, expected)) return;
      problems.push(`${what}: ${JSON.stringify(actual)}, not ${JSON.stringify(expected)}`);
    };
    expect("status", execution.status, "completed");
    expect("answer", execution.output?.text, expectedText);
    expect("effects", harness.effects, scenario.effects);
    expect("keys", new Set(harness.keys).size, new Set(harness.effects).size);
    expect("model calls", harness.modelCalls, scenario.modelCalls);
    expect("tool calls", calls.length, all.length);
    const again = calls.filter(({ attempts }) => attempts > 1);
    expect(
      "interrupted calls",
      again.map(({ status, attempts }) => ({ status, attempts })),
      scenario.interrupted ? [scenario.interrupted] : [],
    );
    checkHistory(await store.listEvents(id), scenario, expect);
  } catch (error) {
    problems.push(String(error));
  } finally {
    workers.forEach((child) => child.kill("SIGKILL"));
    harness.close();
    await queue.close();
    await database.close();
    await admin(`drop database if exists ${name} with (force)`);
  }
  return {
    ...row,
    "model calls": harness.modelCalls,
    effects: harness.effects.join(", "),
    "as expected": problems.length === 0,
    problems,
  };
}

function checkHistory(
  events: ExecutionEvent[],
  { killAt }: Scenario,
  expect: (what: string, actual: unknown, expected: unknown) => void,
): void {
  const positions = events.map((_, index) => index + 1);
  expect(
    "sequence",
    events.map(({ sequence }) => sequence),
    positions,
  );
  expect("last event", events.at(-1)?.type, "agent.completed");
  const started = events.filter(({ type }) => type === "execution.started");
  expect("starts", started.length, 1);
  const repeats = events.filter(
    (event) => event.type === "agent.step.started" && (event.data.attempt ?? 1) > 1,
  );
  expect("repeated steps", repeats.length, killAt === "model:3" ? 1 : 0);
}

async function startWorker(databaseUrl: string, harness: Harness): Promise<ChildProcess> {
  const port = await freePort();
  const child = start(["start.mjs"], {
    CRASH_TEST: "1",
    DATABASE_URL: databaseUrl,
    PORT: String(port),
    HARNESS_URL: harness.url,
    OPENAI_COMPATIBLE_BASE_URL: `${harness.url}/v1`,
  });
  await until(async () => (await fetch(`http://127.0.0.1:${port}/health`)).ok, 30_000);
  return child;
}

async function build(): Promise<void> {
  const child = start(["node_modules/nitro/dist/cli/index.mjs", "build"], { CRASH_TEST: "1" });
  const code = await new Promise((resolve) => child.once("exit", resolve));
  if (code !== 0) throw new Error("The worker did not build.");
}

function start(args: string[], env: NodeJS.ProcessEnv): ChildProcess {
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ["ignore", process.env.VERBOSE ? "inherit" : "ignore", "inherit"],
  });
  children.add(child);
  return child;
}

async function admin(sql: string): Promise<void> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout(work: Promise<void>, ms: number, message: string): Promise<void> {
  const timeout = sleep(ms).then(() => Promise.reject(new Error(message)));
  await Promise.race([work, timeout]);
}

async function until(check: () => Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check().catch(() => false)) return;
    await sleep(250);
  }
  throw new Error(`Timed out after ${timeoutMs} ms`);
}
