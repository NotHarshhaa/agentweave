import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { connectDatabase, PostgresExecutionStore } from "@agentweave/database";
import { migrateDatabase } from "@workflow/world-postgres";
import pg from "pg";
import { agent, prompt } from "./agent.ts";
import { expectedText, startHarness } from "./harness.ts";
import type { Harness, Moment } from "./harness.ts";

/**
 * Kills an agent's process at a chosen moment and reports whether the run finishes anyway, how long
 * that takes, and what was done twice. Each scenario has its own database, so they run together.
 */
interface Scenario {
  name: string;
  killAt?: Moment;
  /** A second server is already running and takes over. Otherwise the killed one is restarted. */
  standby?: boolean;
  runtime?: "current";
  /** Save each step before starting the next. By default the SDK runs up to 10 steps ahead. */
  saveFirst?: boolean;
}

interface Result {
  scenario: string;
  outcome: string;
  "recovery (s)": string;
  "model calls": number;
  effects: string;
  "unique keys": number;
}

const kills: { name: string; killAt: Moment }[] = [
  { name: "during a model call", killAt: "model:3" },
  { name: "before a tool's effect", killAt: "before:two" },
  { name: "after a tool's effect", killAt: "effect:two" },
];
const scenarios: Scenario[] = [
  { name: "no crash" },
  ...kills.map(({ name, killAt }) => ({ name: `killed ${name}`, killAt })),
  ...kills.map(({ name, killAt }) => ({
    name: `save first, killed ${name}`,
    killAt,
    saveFirst: true,
  })),
  { name: "killed, standby server takes over", killAt: "before:two", standby: true },
  { name: "v0.1.0 runtime, killed before effect", killAt: "before:two", runtime: "current" },
];
// Recovery has two paths, and the slower one takes over a minute.
const waitMs = 120_000;

const root = fileURLToPath(new URL("..", import.meta.url));
const adminUrl = process.env.DATABASE_URL;
if (!adminUrl) throw new Error("Set DATABASE_URL to a server where databases can be created.");

const children = new Set<ChildProcess>();
process.on("exit", () => children.forEach((child) => child.kill("SIGKILL")));

const results = await Promise.all(scenarios.map(run));
console.table(results);
const survived = results.every(
  ({ outcome }, index) => scenarios[index]!.runtime === "current" || outcome === "completed",
);
process.exit(survived ? 0 : 1);

async function run(scenario: Scenario, index: number): Promise<Result> {
  const database = `agentweave_crash_test_${index}`;
  await admin(`drop database if exists ${database} with (force)`);
  await admin(`create database ${database}`);
  const url = new URL(adminUrl!);
  url.pathname = `/${database}`;

  let killedAt = 0;
  let onKilled = () => {};
  const killed = new Promise<void>((resolve, reject) => {
    onKilled = resolve;
    if (scenario.killAt) {
      setTimeout(() => reject(new Error(`never reached ${scenario.killAt}`)), 30_000);
    }
  });
  killed.catch(() => {});
  const processes: ChildProcess[] = [];
  const harness = await startHarness(scenario.killAt, (pid) => {
    const victim = processes.find((child) => child.pid === pid) ?? processes[0]!;
    victim.once("exit", () => {
      killedAt = Date.now();
      onKilled();
    });
    victim.kill("SIGKILL");
  });

  const env = {
    ...process.env,
    DATABASE_URL: url.href,
    HARNESS_URL: harness.url,
    OPENAI_COMPATIBLE_BASE_URL: `${harness.url}/v1`,
  };
  try {
    const outcome =
      scenario.runtime === "current"
        ? await runCurrent(env, processes, killed)
        : await runDurable(scenario, env, processes, killed);
    return {
      scenario: scenario.name,
      outcome,
      "recovery (s)":
        killedAt && outcome === "completed" ? ((Date.now() - killedAt) / 1000).toFixed(1) : "-",
      ...summary(harness),
    };
  } catch (error) {
    return {
      scenario: scenario.name,
      outcome: `error: ${String(error)}`,
      "recovery (s)": "-",
      ...summary(harness),
    };
  } finally {
    processes.forEach((child) => child.kill("SIGKILL"));
    harness.close();
    await admin(`drop database if exists ${database} with (force)`);
  }
}

async function runDurable(
  scenario: Scenario,
  env: NodeJS.ProcessEnv,
  processes: ChildProcess[],
  killed: Promise<void>,
): Promise<string> {
  await migrateDatabase(env.DATABASE_URL!);
  const startServer = async () => {
    const port = await freePort();
    const child = start([".output/server/index.mjs"], {
      ...env,
      ...(scenario.saveFirst && { WORKFLOW_RUN_AHEAD_DEPTH: "0", WORKFLOW_TURBO: "0" }),
      PORT: String(port),
      HOST: "127.0.0.1",
      WORKFLOW_TARGET_WORLD: "@workflow/world-postgres",
      WORKFLOW_POSTGRES_URL: env.DATABASE_URL,
      // The documented value for more than one process.
      WORKFLOW_POSTGRES_JOB_LOCK_STALE_SECONDS: "30",
    });
    processes.push(child);
    const url = `http://127.0.0.1:${port}`;
    await until(async () => (await fetch(`${url}/health`)).ok, 30_000);
    return { url, child };
  };

  const servers = [await startServer()];
  if (scenario.standby) servers.push(await startServer());
  const response = await fetch(`${servers[0]!.url}/runs`, {
    method: "POST",
    body: JSON.stringify({ agent, prompt }),
  });
  if (!response.ok) throw new Error(await response.text());
  const { runId } = (await response.json()) as { runId: string };

  if (scenario.killAt) {
    await killed;
    if (!scenario.standby) servers.push(await startServer());
  }
  const alive = servers.find(({ child }) => child.signalCode === null && child.exitCode === null)!;
  let last = { status: "unknown", output: null as { text: string } | null };
  await until(async () => {
    last = (await (await fetch(`${alive.url}/runs/${runId}`)).json()) as typeof last;
    return !["pending", "running"].includes(last.status);
  }, waitMs).catch(() => {});
  if (last.status === "completed" && last.output?.text !== expectedText) {
    return `wrong answer: ${JSON.stringify(last.output)}`;
  }
  return last.status;
}

async function runCurrent(
  env: NodeJS.ProcessEnv,
  processes: ChildProcess[],
  killed: Promise<void>,
): Promise<string> {
  processes.push(start(["scripts/current-runtime.ts"], env));
  await killed;
  processes.push(start(["scripts/current-runtime.ts", "idle"], env));
  await new Promise((resolve) => setTimeout(resolve, 20_000));
  const database = connectDatabase(env.DATABASE_URL!);
  const [execution] = await new PostgresExecutionStore(database.db).listExecutions();
  await database.close();
  return `${execution?.status} 20 s later`;
}

function summary({ modelCalls, effects, keys }: Harness) {
  return {
    "model calls": modelCalls,
    effects: effects.join(", "),
    "unique keys": new Set(keys).size,
  };
}

function start(args: string[], env: NodeJS.ProcessEnv): ChildProcess {
  const child = spawn(process.execPath, args, {
    cwd: root,
    env,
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

async function until(check: () => Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check().catch(() => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out after ${timeoutMs} ms`);
}
