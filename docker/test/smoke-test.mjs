// Follows "Getting started" in the README as a new user would: starts the platform with Docker,
// joins with the printed link, and runs the built-in assistant from the dashboard. CI runs it.
//
//   node docker/test/smoke-test.mjs
//
// It needs a new clone whose .env has these settings, because it stands in for the model provider:
//   AGENTWEAVE_PROVIDER=openai-compatible
//   OPENAI_COMPATIBLE_BASE_URL=http://host.docker.internal:4999/v1
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

const DASHBOARD = "http://localhost:3001";
const ANSWER = "It is 409.5.";
const account = { email: "smoke@example.test", password: "only-for-this-test" };
let cookie = "";

function docker(...args) {
  return execFileSync("docker", ["compose", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
}

/** Docker returns when the dashboard's container has started, which is a moment before it answers. */
async function start() {
  docker("--profile", "platform", "up", "-d");
  for (let attempt = 0; attempt < 60; attempt++) {
    const response = await fetch(`${DASHBOARD}/sign-in`).catch(() => undefined);
    await response?.text();
    if (response?.ok) return;
    await sleep(1000);
  }
  throw new Error("The dashboard did not answer within a minute.");
}

async function call(method, path, body) {
  const response = await fetch(DASHBOARD + path, {
    method,
    headers: { origin: DASHBOARD, "content-type": "application/json", cookie },
    ...(body && { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  assert.ok(response.ok, `${method} ${path} answered ${response.status}: ${text}`);
  const cookies = response.headers.getSetCookie();
  if (cookies.length) cookie = cookies.map((value) => value.split(";")[0]).join("; ");
  return text ? JSON.parse(text) : undefined;
}

/** Containers reach this like a model server on the user's computer. */
const model = createServer((request, response) => {
  request.resume().on("end", () => {
    const chunk = (delta, finish_reason, usage) =>
      `data: ${JSON.stringify({
        id: "smoke",
        object: "chat.completion.chunk",
        created: 1,
        model: "smoke",
        choices: [{ index: 0, delta, finish_reason }],
        usage,
      })}\n\n`;
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.write(chunk({ role: "assistant", content: ANSWER }, null));
    response.write(
      chunk({}, "stop", { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }),
    );
    response.end("data: [DONE]\n\n");
  });
});

async function runAssistant() {
  const { executionId } = await call("POST", "/api/v1/agents/assistant/executions", {
    input: { prompt: "What is 17.5% of 2340?" },
  });
  for (let attempt = 0; attempt < 60; attempt++) {
    const execution = await call("GET", `/api/v1/executions/${executionId}`);
    if (!["queued", "running"].includes(execution.status)) {
      assert.equal(execution.status, "completed", JSON.stringify(execution));
      assert.ok(JSON.stringify(execution).includes(ANSWER), JSON.stringify(execution));
      return executionId;
    }
    await sleep(1000);
  }
  throw new Error("The run did not end within a minute.");
}

await new Promise((resolve) => model.listen(4999, "0.0.0.0", resolve));
try {
  console.log("Starting the platform");
  await start();

  console.log("Joining with the printed link");
  const token = /\/join#(\S+)/.exec(docker("exec", "-T", "api", "user", "invite", "admin"))?.[1];
  assert.ok(token, "No link was printed.");
  await call("POST", "/api/session/join", { token, name: "Smoke Test", ...account });

  console.log("Running the assistant");
  const first = await runAssistant();

  console.log("Stopping and starting again");
  docker("--profile", "platform", "down");
  await start();
  await call("POST", "/api/session/sign-in", account);
  assert.equal((await call("GET", `/api/v1/executions/${first}`)).status, "completed");
  await runAssistant();

  console.log("Checking that the worker is private");
  await assert.rejects(fetch("http://localhost:3070/health"));
  console.log("Everything works");
} finally {
  model.close();
  model.closeAllConnections();
}
