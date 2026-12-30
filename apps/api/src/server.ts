import { connectWorkflow } from "@agentweave/agent-runtime/workflow";
import {
  ApiKeyStore,
  AuditLog,
  BudgetStore,
  connectDatabase,
  McpServerStore,
  OrganizationStore,
  PriceStore,
  UsageStore,
  UserStore,
} from "@agentweave/database";
import { readMcpTools, ToolCatalog } from "@agentweave/mcp";
import { createEmbedder } from "@agentweave/providers";
import { agents, providers, tools as registry } from "@agentweave/registries";
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { authenticateWith } from "./authenticate.js";
import { checkAgents } from "./check-agents.js";
import { openProjectWith } from "./project-services.js";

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
const { db } = database;
const mcpServers = new McpServerStore(db);
const accounts = {
  users: new UserStore(db),
  keys: new ApiKeyStore(db),
  organizations: new OrganizationStore(db),
};
const shutdown = new AbortController();

const app = createApp({
  agents,
  providers: providers.list(),
  mcp: { store: mcpServers, readTools: readMcpTools },
  openProject: openProjectWith({
    db,
    queue,
    providers,
    embed: createEmbedder(providers),
    tools: new ToolCatalog({ registry, servers: mcpServers }),
  }),
  verifyKey: authenticateWith(accounts),
  accounts,
  governance: {
    organizations: accounts.organizations,
    audit: new AuditLog(db),
    budgets: new BudgetStore(db),
    prices: new PriceStore(db),
    usage: new UsageStore(db),
  },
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
