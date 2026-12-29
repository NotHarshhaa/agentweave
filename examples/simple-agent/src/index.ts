import { InMemoryExecutionStore } from "@agentweave/agent-core";
import { ToolLoopRuntime } from "@agentweave/agent-runtime";
import { connectDatabase, PostgresExecutionStore } from "@agentweave/database";
import { createDefaultProviderRegistry } from "@agentweave/providers";
import { calculatorTool, ToolRegistry } from "@agentweave/tool-registry";
import { assistant, currentTimeTool } from "./agent.js";

const prompt =
  process.argv.slice(2).join(" ") ||
  "What time is it in Kolkata, and how many seconds are there in 17.5 days?";

const { DATABASE_URL } = process.env;
const database = DATABASE_URL ? connectDatabase(DATABASE_URL) : undefined;
if (!database) console.log("DATABASE_URL is not set, so this run will not be saved.\n");

const runtime = new ToolLoopRuntime({
  store: database ? new PostgresExecutionStore(database.db) : new InMemoryExecutionStore(),
  providers: createDefaultProviderRegistry(),
  tools: new ToolRegistry().register(calculatorTool, currentTimeTool),
});

const interrupt = new AbortController();
process.once("SIGINT", () => interrupt.abort());

try {
  console.log(`> ${prompt}\n`);
  const { events, result } = await runtime.stream({
    agent: assistant,
    input: { prompt },
    metadata: { source: "examples/simple-agent" },
    abortSignal: interrupt.signal,
  });

  for await (const event of events) {
    switch (event.type) {
      case "agent.output.delta":
        process.stdout.write(event.data.text);
        break;
      case "tool.call.started":
        console.log(`[${event.data.toolName}] ${JSON.stringify(event.data.input)}`);
        break;
      case "tool.call.completed":
        console.log(`[${event.data.toolName}] -> ${JSON.stringify(event.data.output)}`);
        break;
      case "tool.call.failed":
        console.log(`[${event.data.toolName}] failed: ${event.data.error.message}`);
        break;
      default:
        break;
    }
  }

  const execution = await result;
  console.log(
    `\n\n${execution.status}: ${execution.usage.totalTokens} tokens, agent version ${execution.agentVersion}`,
  );
  if (execution.error) {
    console.error(`${execution.error.code}: ${execution.error.message}`);
    process.exitCode = 1;
  }
  if (database) console.log(`See it again with: pnpm example:history ${execution.id}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await database?.close();
}
