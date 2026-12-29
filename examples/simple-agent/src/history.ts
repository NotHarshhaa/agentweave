import { connectDatabase, PostgresExecutionStore } from "@agentweave/database";

const { DATABASE_URL } = process.env;
if (!DATABASE_URL) {
  console.error("Set DATABASE_URL to read the execution history.");
  process.exit(1);
}

const [executionId] = process.argv.slice(2);
const database = connectDatabase(DATABASE_URL);
const store = new PostgresExecutionStore(database.db);

try {
  if (executionId) {
    await showExecution(executionId);
  } else {
    for (const { id, createdAt, status, input } of await store.listExecutions({ limit: 20 })) {
      console.log(`${id}  ${createdAt.toISOString()}  ${status.padEnd(9)}  ${input.prompt}`);
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await database.close();
}

async function showExecution(id: string): Promise<void> {
  const execution = await store.getExecution(id);
  if (!execution) {
    console.error(`Execution "${id}" does not exist.`);
    process.exitCode = 1;
    return;
  }
  const { agentId, agentVersion, status, input, output, error } = execution;
  console.log(`${agentId} v${agentVersion}: ${status}\n> ${input.prompt}\n`);
  for (const event of await store.listEvents(id)) {
    console.log(
      `${String(event.sequence).padStart(3)}  ${event.type}  ${JSON.stringify(event.data)}`,
    );
  }
  console.log(`\n${output?.text ?? error?.message ?? ""}`);
}
