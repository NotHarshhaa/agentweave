import { DurableRuntime, EvaluationRuntime, WorkflowRuntime } from "@agentweave/agent-runtime";
import { connectWorkflow } from "@agentweave/agent-runtime/workflow";
import {
  ApiKeyStore,
  connectDatabase,
  ConversationStore,
  DatasetStore,
  EvaluationRunStore,
  ManagedAgentStore,
  McpServerStore,
  MemoryStore,
  PostgresExecutionStore,
  SESSION_PREFIX,
  UserStore,
  WorkflowRunStore,
  WorkflowStore,
} from "@agentweave/database";
import { readMcpTools, ToolCatalog } from "@agentweave/mcp";
import { MemoryLibrary, MemoryTools } from "@agentweave/memory";
import { createEmbedder } from "@agentweave/providers";
import { agents, providers, tools as registry } from "@agentweave/registries";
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
checkAgents(agents, providers, registry);

const database = connectDatabase(databaseUrl);
const queue = connectWorkflow(databaseUrl);
const store = new PostgresExecutionStore(database.db);
const keys = new ApiKeyStore(database.db);
const users = new UserStore(database.db);
const mcpServers = new McpServerStore(database.db);
const memories = new MemoryStore(database.db);
const library = new MemoryLibrary({ store: memories, embed: createEmbedder(providers) });
const tools = new MemoryTools({
  library,
  others: new ToolCatalog({ registry, servers: mcpServers }),
});
const evaluationRuns = new EvaluationRunStore(database.db);
const workflowRuns = new WorkflowRunStore(database.db);
const runtime = new DurableRuntime({
  store,
  providers,
  tools,
  startRun: queue.startRun,
  wakeRun: queue.wakeRun,
});
const shutdown = new AbortController();

const app = createApp({
  agents,
  managedAgents: new ManagedAgentStore(database.db),
  providers: providers.list(),
  memory: { store: memories, library, providers: providers.listEmbedding() },
  conversations: new ConversationStore(database.db),
  evaluations: {
    datasets: new DatasetStore(database.db),
    runs: evaluationRuns,
    runtime: new EvaluationRuntime({
      runs: evaluationRuns,
      queue,
      check: (agent) => runtime.check(agent),
    }),
  },
  tools,
  mcp: { store: mcpServers, readTools: readMcpTools },
  store,
  runtime,
  workflows: {
    store: new WorkflowStore(database.db),
    runs: workflowRuns,
    runtime: new WorkflowRuntime({
      runs: workflowRuns,
      queue,
      check: (agent) => runtime.check(agent),
    }),
  },
  verifyKey: async (key) => {
    if (key.startsWith(`${SESSION_PREFIX}_`)) {
      const user = await users.verifySession(key);
      return user && { name: user.name, role: user.role, userId: user.id };
    }
    const found = await keys.verify(key);
    return found && { name: found.name, role: found.role, userId: null };
  },
  accounts: { users, keys },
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
