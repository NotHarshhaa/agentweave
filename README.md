<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg">
    <img src="assets/banner-light.svg" alt="AgentWeave" width="100%">
  </picture>
</h1>

[![CI](https://github.com/NotHarshhaa/agentweave/actions/workflows/ci.yml/badge.svg)](https://github.com/NotHarshhaa/agentweave/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

An open-source platform for building and running AI agents in TypeScript, built on the [Vercel AI SDK](https://ai-sdk.dev/).

Define an agent, give it tools, run it against any major model provider, stream its events, and keep a full history of every run in PostgreSQL.

> **Early development.** v0.1.0 is the foundation: the runtime and its storage. The HTTP API is new, and there is no dashboard yet. See the [roadmap](#roadmap) and the [known limits](CHANGELOG.md#known-limits).

## Getting started

You need Node.js 22.12 or later, pnpm 12, Docker (or your own PostgreSQL server), and an API key for a model provider.

```bash
git clone https://github.com/NotHarshhaa/agentweave.git
cd agentweave
pnpm install
cp .env.example .env
```

Set your provider's API key in `.env`, then start PostgreSQL and run the [example agent](examples/simple-agent):

```bash
docker compose up -d
pnpm db:migrate
pnpm example "What is 17.5% of 2340?"
```

List past executions, or show every event of one:

```bash
pnpm example:history
pnpm example:history <execution-id>
```

To try the example without a database, leave `DATABASE_URL` empty. Its history is then lost when it exits.

## Usage

The packages are not on npm yet, so for now this code has to live inside the workspace.

```typescript
import { defineAgent } from "@agentweave/agent-core";
import { ToolLoopRuntime } from "@agentweave/agent-runtime";
import { connectDatabase, PostgresExecutionStore } from "@agentweave/database";
import { createDefaultProviderRegistry } from "@agentweave/providers";
import { defineTool, ToolRegistry } from "@agentweave/tool-registry";
import { z } from "zod";

const wordCount = defineTool({
  name: "word_count",
  description: "Counts the words in a text.",
  inputSchema: z.object({ text: z.string() }),
  execute: ({ text }) => ({ words: text.split(/\s+/).filter(Boolean).length }),
});

const editor = defineAgent({
  id: "editor",
  name: "Editor",
  model: { provider: "google", modelId: "gemini-flash-latest" },
  instructions: "You edit text. Use word_count to check lengths.",
  tools: ["word_count"],
  execution: { maxSteps: 5, timeoutMs: 30_000 },
});

const database = connectDatabase(process.env.DATABASE_URL!);
const runtime = new ToolLoopRuntime({
  store: new PostgresExecutionStore(database.db),
  providers: createDefaultProviderRegistry(),
  tools: new ToolRegistry().register(wordCount),
});

const { events, result } = await runtime.stream({
  agent: editor,
  input: { prompt: "Shorten this to ten words: ..." },
});
for await (const event of events) {
  if (event.type === "agent.output.delta") process.stdout.write(event.data.text);
}

const execution = await result;
console.log(execution.status, execution.usage);
await database.close();
```

- An agent can call only the tools it lists, even if others are registered.
- Changing an agent's definition creates a new version of it. Each execution records the version it used.
- Agent failures do not throw. Check `status` (`completed`, `failed` or `cancelled`) and `error`.

### Runs that survive a crash

`ToolLoopRuntime` runs agents in your own process, so they stop when it does. `DurableRuntime` has the same methods but hands them to a separate [worker](apps/worker). If the worker is killed, a restarted or second one continues from the last saved step.

Start the worker with `pnpm worker`, then:

```typescript
import { DurableRuntime } from "@agentweave/agent-runtime";
import { connectWorkflow } from "@agentweave/agent-runtime/workflow";

const queue = connectWorkflow(process.env.DATABASE_URL!);
const runtime = new DurableRuntime({ store, providers, tools, startRun: queue.startRun });

const id = await runtime.start({ agent, input: { prompt: "..." } }); // Returns at once.
```

- The worker must have the same providers and tools: add yours in [`packages/registries`](packages/registries/src/index.ts).
- A tool that was interrupted is not run again unless it sets `onInterrupted: "retry"`, because it may already have taken effect.
- `runtime.cancel(id)` works from any process. Within about a second the model call is aborted, and so is a running tool's `abortSignal`, so pass that on to whatever the tool waits for.
- `followExecution(store, id, { afterSequence })` streams a run's events from any process.

### HTTP API

Any application can start an agent over HTTP, stream its events and cancel it. Start the worker first, because it creates the queue's tables:

```bash
pnpm db:migrate
pnpm api-key create "My website"   # Prints the key once
pnpm worker                        # In one terminal
pnpm api                           # In another, on port 3000
```

```bash
curl http://localhost:3000/api/v1/agents/assistant/executions \
  -H "Authorization: Bearer $KEY" \
  -d '{ "input": { "prompt": "What is 17.5% of 2340?" } }'

curl -N http://localhost:3000/api/v1/executions/<execution-id>/events -H "Authorization: Bearer $KEY"
```

Add your agents in [`packages/registries`](packages/registries/src/index.ts). The endpoints are described in the [API's README](apps/api).

### Model providers

| Provider id | Provider | Environment variable |
|---|---|---|
| `google` | Google Gemini | `GOOGLE_GENERATIVE_AI_API_KEY` |
| `openai` | OpenAI | `OPENAI_API_KEY` |
| `anthropic` | Anthropic | `ANTHROPIC_API_KEY` |
| `gateway` | Vercel AI Gateway | `AI_GATEWAY_API_KEY` |
| `openai-compatible` | Any OpenAI-compatible endpoint, including local ones such as Ollama | `OPENAI_COMPATIBLE_BASE_URL` |

The example uses Gemini unless you change `AGENTWEAVE_PROVIDER` and `AGENTWEAVE_MODEL`. Any other AI SDK provider can be added with `registry.register("my-provider", provider)`.

## Packages

| Package | Purpose |
|---|---|
| [`agent-core`](packages/agent-core) | Schemas for agents, executions and events, the execution lifecycle, and an in-memory store |
| [`agent-runtime`](packages/agent-runtime) | Runs agents with the AI SDK's `ToolLoopAgent`: streaming, step and time limits, cancellation. `DurableRuntime` hands them to the worker |
| [`providers`](packages/providers) | Model provider registry |
| [`tool-registry`](packages/tool-registry) | Typed custom tools and a built-in calculator |
| [`database`](packages/database) | PostgreSQL schema, migrations and execution store |
| [`registries`](packages/registries) | The agents, tools and providers of your deployment, shared by the API and the worker |
| [`api`](apps/api) | HTTP API: starts, streams and cancels executions, with API keys |
| [`worker`](apps/worker) | Runs durable executions, and resumes them after a crash |

Only `providers` and `agent-runtime` may import the AI SDK, which a lint rule enforces.

## Roadmap

- [x] **Foundation:** agent schemas, runtime, model providers, custom tools, execution history
- [ ] **Agent engineering:** ~~HTTP API, API keys~~, user accounts, agent builder and playground, MCP servers, tool permissions
- [ ] **Orchestration:** ~~background workers, durable execution~~, multi-agent workflows, human approval
- [ ] **Memory and evaluation:** conversations, semantic memory, datasets, regression tests
- [ ] **Observability and governance:** tracing, cost tracking, access control, audit logs, budgets
- [ ] **Deployment:** Docker, Kubernetes and Vercel

## Contributing

Bug reports and ideas are welcome in [issues](https://github.com/NotHarshhaa/agentweave/issues). To send a change, fork the repository, create a branch, and open a pull request once `pnpm check` passes.

| Command | What it does |
|---|---|
| `pnpm check` | Builds, type-checks, tests and lints everything, as CI does |
| `pnpm test` | Runs the tests. They need no database server or API key |
| `pnpm worker:crash-test` | Kills workers and checks that their runs recover. Needs a PostgreSQL server |
| `pnpm format` | Formats the code |
| `pnpm db:generate` | Creates a migration after a change to the database schema |

Set `TEST_DATABASE_URL` to also run the database tests against a PostgreSQL server.

## License

[MIT](LICENSE)
