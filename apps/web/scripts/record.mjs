// Saves a finished run as a recording for the website's demo:
//   pnpm --filter @agentweave/web record <run-id> <name>
// It needs the API to be running. Recordings are public, so read the file before committing it.
import { writeFile } from "node:fs/promises";

const [id, name] = process.argv.slice(2);
const { AGENTWEAVE_API_KEY: key, AGENTWEAVE_API_URL: url = "http://127.0.0.1:3000" } = process.env;
if (!id || !/^[a-z0-9-]+$/.test(name ?? "") || !key) {
  console.error("Usage: record <run-id> <name>, with AGENTWEAVE_API_KEY set.");
  process.exit(1);
}

async function get(path) {
  const response = await fetch(`${url}/api/v1/executions/${id}${path}`, {
    headers: { authorization: `Bearer ${key}` },
  });
  if (!response.ok) throw new Error(`The API answered ${response.status} for ${path || id}.`);
  return response;
}

const run = await (await get("")).json();
if (run.status !== "completed") throw new Error(`The run is ${run.status}, not completed.`);

const callIds = new Map();
const events = (await (await get("/events")).text())
  .split("\n")
  .filter((line) => line.startsWith("data: "))
  .map((line) => {
    // Leaves out the ids, which mean nothing outside the database they came from.
    const { type, timestamp, data } = JSON.parse(line.slice("data: ".length));
    if (!data.toolCallId) return { type, timestamp, data };
    if (!callIds.has(data.toolCallId)) callIds.set(data.toolCallId, `call-${callIds.size + 1}`);
    return { type, timestamp, data: { ...data, toolCallId: callIds.get(data.toolCallId) } };
  });

const file = new URL(`../recordings/${name}.json`, import.meta.url);
await writeFile(file, `${JSON.stringify({ prompt: run.input.prompt, events }, null, 2)}\n`);
console.log(`Saved ${events.length} events to recordings/${name}.json`);
