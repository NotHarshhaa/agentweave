// Starts the built worker with the settings that durable runs depend on. Always start it this way.

const required = {
  // By default the SDK starts a tool before saving the model reply that asked for it. After a crash
  // the model may then ask again under a new id, and the tool could act twice.
  WORKFLOW_RUN_AHEAD_DEPTH: "0",
  WORKFLOW_TURBO: "0",
  WORKFLOW_TARGET_WORLD: "@workflow/world-postgres",
};
const defaults = {
  // Its workflow route accepts any request, so it must not be reachable from outside.
  HOST: "127.0.0.1",
  PORT: "3070",
  // Another worker takes over about this long after a crash. The SDK's own default is 5 minutes.
  WORKFLOW_POSTGRES_JOB_LOCK_STALE_SECONDS: "30",
  // How often to look for executions that the queue has lost track of.
  AGENTWEAVE_RECONCILE_SECONDS: "60",
};

function refuse(message) {
  console.error(message);
  process.exit(1);
}

for (const [name, value] of Object.entries(required)) {
  if ((process.env[name] || value) !== value) {
    refuse(`${name} must be ${value}. Other values could make a tool run twice after a crash.`);
  }
  process.env[name] = value;
}
for (const [name, value] of Object.entries(defaults)) process.env[name] ||= value;

if (!(Number(process.env.AGENTWEAVE_RECONCILE_SECONDS) >= 1)) {
  refuse("AGENTWEAVE_RECONCILE_SECONDS must be a number of at least 1.");
}

const { DATABASE_URL, WORKFLOW_POSTGRES_URL } = process.env;
if (!DATABASE_URL) refuse("Set DATABASE_URL.");
if (WORKFLOW_POSTGRES_URL && WORKFLOW_POSTGRES_URL !== DATABASE_URL) {
  refuse("WORKFLOW_POSTGRES_URL must be unset or the same as DATABASE_URL.");
}

const output = process.env.CRASH_TEST === "1" ? "node_modules/.output-crash-test" : ".output";
await import(`./${output}/server/index.mjs`);
