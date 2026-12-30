import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { defineAgent } from "@agentweave/agent-core";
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
 * Interrupts runs at chosen moments, mostly by killing the worker, and checks that they end as they
 * should, with the expected history and side effects. Each scenario has its own database, so that
 * several can run at the same time. Pass `--only=<part of a name>` to run some of them.
 *
 * This script is an application: it uses DurableRuntime and is not built with Nitro.
 */
interface Scenario {
  name: string;
  /** When to interrupt the run. */
  at?: Moment;
  /** What happens then. By default the worker is killed. */
  by?: "kill" | "freeze" | "cancel" | "kill and cancel" | "kill and lose the queue";
  /** A person has to approve every call. The worker is killed while the second one waits. */
  approve?: boolean;
  /** The application dies after recording the execution, before starting its run. */
  neverStarted?: boolean;
  /** A second worker is already running and takes over. Otherwise the killed one is restarted. */
  standby?: boolean;
  /** Whether the agent's tool says that it can be repeated. */
  retry?: boolean;
  timeoutMs?: number;
  /** Defaults to "completed". */
  outcome?: string;
  /** What the tool did, in order. */
  effects: string[];
  /** 4 means that no model call was repeated. */
  modelCalls: number;
  /** How each tool call ended, with the number of attempts if there was more than one. */
  calls: string[];
}

const all = ["one", "two", "three"];
const twice = ["one", "two", "two", "three"];
const once = ["completed", "completed", "completed"];
const reported = ["completed", "failed x2", "completed"];
const repeated = ["completed", "completed x2", "completed"];
const stopped = ["completed", "interrupted"];
const scenarios: Scenario[] = [
  { name: "no crash", effects: all, modelCalls: 4, calls: once },
  { name: "killed during a model call", at: "model:3", effects: all, modelCalls: 5, calls: once },
  {
    name: "killed before a tool's effect",
    at: "before:two",
    effects: ["one", "three"],
    modelCalls: 4,
    calls: reported,
  },
  {
    name: "killed after a tool's effect",
    at: "effect:two",
    effects: all,
    modelCalls: 4,
    calls: reported,
  },
  {
    // Recovery takes at least 30 seconds, which must not count.
    name: "killed before a repeatable effect, 10 s limit",
    at: "before:two",
    retry: true,
    timeoutMs: 10_000,
    effects: all,
    modelCalls: 4,
    calls: repeated,
  },
  {
    name: "killed after a repeatable effect",
    at: "effect:two",
    retry: true,
    effects: twice,
    modelCalls: 4,
    calls: repeated,
  },
  {
    name: "killed, a second worker takes over",
    at: "before:two",
    standby: true,
    retry: true,
    effects: all,
    modelCalls: 4,
    calls: repeated,
  },
  {
    name: "frozen, a second worker takes over",
    at: "effect:two",
    by: "freeze",
    standby: true,
    effects: all,
    modelCalls: 4,
    calls: reported,
  },
  {
    name: "cancelled during a tool call",
    at: "before:two",
    by: "cancel",
    outcome: "cancelled",
    effects: ["one"],
    modelCalls: 2,
    calls: stopped,
  },
  {
    name: "cancelled during a model call",
    at: "model:3",
    by: "cancel",
    outcome: "cancelled",
    effects: ["one", "two"],
    modelCalls: 3,
    calls: ["completed", "completed"],
  },
  {
    name: "cancelled while the worker is dead",
    at: "before:two",
    by: "kill and cancel",
    retry: true,
    outcome: "cancelled",
    effects: ["one"],
    modelCalls: 2,
    calls: stopped,
  },
  {
    name: "killed while waiting for approval",
    approve: true,
    effects: all,
    modelCalls: 4,
    calls: once,
  },
  {
    name: "application died before starting the run",
    neverStarted: true,
    effects: all,
    modelCalls: 4,
    calls: once,
  },
  {
    name: "killed, and the queue lost the run",
    at: "before:two",
    by: "kill and lose the queue",
    retry: true,
    outcome: "failed (durable_run_lost)",
    effects: ["one"],
    modelCalls: 2,
    calls: stopped,
  },
];
// Recovery has two paths, and the slower one takes over a minute.
const WAIT_MS = 150_000;
const FREEZE_MS = 60_000;
// Work looks for a cancellation once a second.
const STOP_MS = 2_000;

const root = fileURLToPath(new URL("..", import.meta.url));
const adminUrl = process.env.DATABASE_URL;
if (!adminUrl) throw new Error("Set DATABASE_URL to a server where databases can be created.");

const children = new Set<ChildProcess>();
process.on("exit", () => children.forEach((child) => child.kill("SIGKILL")));

if (!process.argv.includes("--no-build")) await build();
const only = process.argv.find((argument) => argument.startsWith("--only="))?.slice(7) ?? "";
const chosen = scenarios.filter(({ name }) => name.includes(only));
if (chosen.length === 0) throw new Error(`No scenario has "${only}" in its name.`);
const results: Awaited<ReturnType<typeof run>>[] = [];
// More at once would use up PostgreSQL's 100 connections, or start workers too slowly.
let started = 0;
await Promise.all(
  Array.from({ length: 5 }, async () => {
    while (started < chosen.length) {
      const index = started++;
      results[index] = await run(chosen[index]!, index);
    }
  }),
);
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

  const { by = "kill" } = scenario;
  const kills = by.startsWith("kill");
  let interruptedAt = 0;
  let onInterrupted = () => {};
  const interrupted = new Promise<void>((resolve) => (onInterrupted = resolve));
  const workers: ChildProcess[] = [];
  const harness = await startHarness(
    scenario.at,
    (pid) => {
      const mark = () => {
        interruptedAt = Date.now();
        onInterrupted();
      };
      if (!kills) return mark();
      const victim = workers.find((child) => child.pid === pid) ?? workers[0]!;
      victim.once("exit", mark);
      victim.kill("SIGKILL");
    },
    scenario.by === "freeze" ? FREEZE_MS : 0,
  );

  const database = connectDatabase(url.href);
  const queue = connectWorkflow(url.href);
  const problems: string[] = [];
  const row = { scenario: scenario.name, outcome: "", "recovery (s)": "-", "stopped (s)": "-" };
  try {
    await database.migrate();
    await migrateDatabase(url.href);
    workers.push(await startWorker(url.href, harness));
    if (scenario.standby) workers.push(await startWorker(url.href, harness));

    const store = new PostgresExecutionStore(database.db);
    const runtime = new DurableRuntime({
      store,
      providers,
      tools,
      startRun: queue.startRun,
      wakeRun: queue.wakeRun,
    });
    const agent = defineAgent({
      id: "crash-test",
      name: "Crash test",
      model: { provider: "openai-compatible", modelId: "fake" },
      instructions: "Record the items.",
      tools: [scenario.retry ? "record_retry" : "record"],
      ...(scenario.approve && { permissions: { record: "ask" as const } }),
      execution: { timeoutMs: scenario.timeoutMs ?? 60_000 },
    });
    const input = { prompt: "Record one, two and three." };
    let id: string;
    if (scenario.neverStarted) {
      id = randomUUID();
      await store.createExecution({ id, agent, input, metadata: {}, durable: true });
      interruptedAt = Date.now();
    } else {
      id = await runtime.start({ agent, input });
      // As if this process had not learned that the run started. It must not run twice.
      await queue.startRun(id);
    }

    if (scenario.approve) {
      for (const item of all) {
        const pending = async () => (await store.listApprovals({ status: "pending" }))[0];
        await until(async () => (await pending()) !== undefined, 60_000);
        const effects = harness.effects.length;
        if (item === "two") {
          const [victim] = workers;
          const exited = new Promise((resolve) => victim!.once("exit", resolve));
          victim!.kill("SIGKILL");
          await exited;
          interruptedAt = Date.now();
        }
        const approval = (await pending())!;
        if (effects !== all.indexOf(item)) problems.push(`"${item}" did not wait for approval`);
        await runtime.decide(approval.id, { approved: true });
        if (item === "two") workers.push(await startWorker(url.href, harness));
      }
    }
    if (scenario.at) {
      await withTimeout(interrupted, 30_000, `never reached ${scenario.at}`);
      if (by.endsWith("cancel")) await runtime.cancel(id);
      if (by === "kill and lose the queue") await loseQueue(url.href);
      if (kills && !scenario.standby) workers.push(await startWorker(url.href, harness));
    }
    const ended = async () => (await store.getExecution(id))?.completedAt != null;
    await until(ended, WAIT_MS).catch(() => problems.push("did not finish"));
    const endedAt = Date.now();
    if (by === "freeze") {
      // The frozen worker wakes up and tries to report a result that is no longer wanted.
      await sleep(Math.max(0, interruptedAt + FREEZE_MS + 5_000 - endedAt));
    }
    if (by === "cancel") {
      // The work must be dropped at once, not only when it would have ended.
      await until(async () => harness.droppedAt > 0, 10_000).catch(() => {});
      const stoppedAfter = harness.droppedAt - interruptedAt;
      if (!harness.droppedAt) problems.push("the cancelled work was not stopped");
      else if (stoppedAfter > STOP_MS) problems.push(`stopped only after ${stoppedAfter} ms`);
      row["stopped (s)"] = (stoppedAfter / 1000).toFixed(1);
    }
    if (by !== "kill and lose the queue") {
      // The queue's own run must end too, and nothing may follow.
      const settled = async () => (await queue.getRunState(id)) === "ended";
      await until(settled, WAIT_MS).catch(() => problems.push("its run in the queue did not end"));
    }

    const execution = (await store.getExecution(id))!;
    const calls = await store.listToolInvocations(id);
    row.outcome = execution.status + (execution.error ? ` (${execution.error.code})` : "");
    if (interruptedAt && by !== "cancel")
      row["recovery (s)"] = ((endedAt - interruptedAt) / 1000).toFixed(1);
    const expect = (what: string, actual: unknown, expected: unknown) => {
      if (isDeepStrictEqual(actual, expected)) return;
      problems.push(`${what}: ${JSON.stringify(actual)}, not ${JSON.stringify(expected)}`);
    };
    expect("outcome", row.outcome, scenario.outcome ?? "completed");
    if (!scenario.outcome) expect("answer", execution.output?.text, expectedText);
    expect("effects", harness.effects, scenario.effects);
    expect("keys", new Set(harness.keys).size, new Set(harness.effects).size);
    expect("model calls", harness.modelCalls, scenario.modelCalls);
    expect(
      "tool calls",
      calls.map(({ status, attempts }) => (attempts > 1 ? `${status} x${attempts}` : status)),
      scenario.calls,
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
  { at, by = "kill", outcome = "completed" }: Scenario,
  expect: (what: string, actual: unknown, expected: unknown) => void,
): void {
  const positions = events.map((_, index) => index + 1);
  expect(
    "sequence",
    events.map(({ sequence }) => sequence),
    positions,
  );
  const last = { completed: "agent.completed", cancelled: "execution.cancelled" }[outcome];
  expect("last event", events.at(-1)?.type, last ?? "agent.failed");
  const started = events.filter(({ type }) => type === "execution.started");
  expect("starts", started.length, 1);
  const repeats = events.filter(
    (event) => event.type === "agent.step.started" && (event.data.attempt ?? 1) > 1,
  );
  expect("repeated steps", repeats.length, at === "model:3" && by === "kill" ? 1 : 0);
}

async function startWorker(databaseUrl: string, harness: Harness): Promise<ChildProcess> {
  const port = await freePort();
  const child = start(["start.mjs"], {
    CRASH_TEST: "1",
    DATABASE_URL: databaseUrl,
    PORT: String(port),
    HARNESS_URL: harness.url,
    AGENTWEAVE_RECONCILE_SECONDS: "10",
    OPENAI_COMPATIBLE_BASE_URL: `${harness.url}/v1`,
  });
  await until(async () => (await fetch(`http://127.0.0.1:${port}/health`)).ok, 30_000);
  return child;
}

/** As if the queue's tables had been restored from an older backup. */
async function loseQueue(databaseUrl: string): Promise<void> {
  await query(databaseUrl, "delete from workflow.workflow_hooks");
  await query(databaseUrl, "delete from workflow.workflow_runs");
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
  await query(adminUrl!, sql);
}

async function query(connectionString: string, sql: string): Promise<void> {
  const client = new pg.Client({ connectionString });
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
