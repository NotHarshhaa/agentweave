import { ToolLoopRuntime } from "@agentweave/agent-runtime";
import { connectDatabase, PostgresExecutionStore } from "@agentweave/database";
import { createDefaultProviderRegistry } from "@agentweave/providers";
import { tools } from "../tools.ts";
import { agent, prompt } from "./agent.ts";

/** Runs the test agent on the v0.1.0 runtime, for comparison. "idle" only starts the runtime. */
const database = connectDatabase(process.env.DATABASE_URL!);
await database.migrate();
const runtime = new ToolLoopRuntime({
  store: new PostgresExecutionStore(database.db),
  providers: createDefaultProviderRegistry(),
  tools,
});
if (process.argv[2] !== "idle") await runtime.execute({ agent, input: { prompt } });
else await new Promise((resolve) => setTimeout(resolve, 60_000));
