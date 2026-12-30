import { DurableRuntime } from "@agentweave/agent-runtime";
import { connectWorkflow } from "@agentweave/agent-runtime/workflow";
import { ApiKeyStore, connectDatabase, PostgresExecutionStore } from "@agentweave/database";
import { agents, providers, tools } from "@agentweave/registries";
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { checkAgents } from "./check-agents.js";

// Not HOST and PORT, because the worker reads those from the same .env and must stay private.
const hostname = process.env.AGENTWEAVE_API_HOST || "127.0.0.1";
const port = Number(process.env.AGENTWEAVE_API_PORT || 3000);
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("Set DATABASE_URL.");
  process.exit(1);
}
checkAgents(agents, providers, tools);

const database = connectDatabase(databaseUrl);
const queue = connectWorkflow(databaseUrl);
const store = new PostgresExecutionStore(database.db);
const keys = new ApiKeyStore(database.db);
const shutdown = new AbortController();

const app = createApp({
  agents,
  tools,
  store,
  runtime: new DurableRuntime({ store, providers, tools, startRun: queue.startRun }),
  verifyKey: async (key) => (await keys.verify(key)) !== null,
  shutdown: shutdown.signal,
});
const server = serve({ fetch: app.fetch, hostname, port }, () => {
  console.log(`The API is listening on http://${hostname}:${port}/api/v1`);
});
server.on("error", (error) => {
  console.error("The API could not start.", error);
  process.exit(1);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    shutdown.abort();
    // Requests in progress finish first. Executions carry on in the worker.
    server.close(() => {
      void Promise.allSettled([queue.close(), database.close()]).then(() => process.exit(0));
    });
  });
}
