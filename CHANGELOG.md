# Changelog

## 0.3.0 — Docker (2026-12-31)

Setting up AgentWeave now takes Git, Docker and one command, instead of Node.js, pnpm and three terminals. To update from 0.2.0, follow [Updating](README.md#updating). The database does not change.

- **One command starts everything.** `docker compose --profile platform up -d` builds and starts the database, the worker, the API and the dashboard, and updates the tables first. It needs neither Node.js nor pnpm. `docker compose exec api user invite admin` then prints the link for the first account. Without the profile, `docker compose up -d` still starts only PostgreSQL. No images are published yet, so they are built from your clone. See [Getting started](README.md#getting-started).
- **Tested on Linux.** CI builds the image on x64 and ARM, starts the platform as the README says, and runs an agent from the dashboard.

### Known limits

- There are no npm packages or published Docker images yet. Docker builds AgentWeave from a clone of the repository.
- The API and the dashboard can only be opened on the computer they run on. To share them, put a proxy that adds HTTPS in front. Never expose the worker, which has no access control.
- In Docker, an MCP server on your own computer cannot get a token over plain HTTP, because AgentWeave sends tokens only to `https` or `localhost` addresses. Use HTTPS, or run AgentWeave from source.
- Runs of `ToolLoopRuntime` stop with the process that started them. Use `DurableRuntime`, the HTTP API or the dashboard for runs that survive a crash.
- Prompts, tool inputs and tool outputs are stored as plain text.

## 0.2.0 — Platform (2026-12-31)

AgentWeave is now a platform you can run: a dashboard, an HTTP API and a worker, with accounts, workflows, memory, evaluation and cost tracking. To set it up, follow [Getting started](README.md#getting-started). To update from 0.1.0, follow [Updating](README.md#updating).

- **New look.** The dashboard and the website are black, white and grey, with sharp edges and larger type. States differ by icon and shape instead of color. The sidebar of the dashboard can be dragged to any width. The website has interactive sections about the core capabilities, the Vercel AI SDK, crash recovery, workflows and the architecture. Building either app now downloads the Inter font. The README has new banners in the same look. The README and the website show screenshots of the dashboard.
- **Organizations and projects.** Every agent, workflow, run, conversation, memory and dataset belongs to a project, which only the members of its organization can use. What exists moves to the project `default`. The HTTP API picks the project with the header `X-AgentWeave-Project`.
- **Cost tracking.** Admins enter what models cost, and every run then has a cost. Earlier calls without a price get one too. The dashboard has a Usage page.
- **Budgets.** Organizations, projects and agents can be limited to an amount per day or month. Durable runs then stop with `budget_exhausted`.
- **Tracing.** The dashboard shows the trace of a run. The worker sends traces to an OpenTelemetry collector if `OTEL_EXPORTER_OTLP_ENDPOINT` is set. The new `packages/observability` does both.
- **Audit log.** Changes made over HTTP, in the dashboard or with the command-line tools are recorded with who made them.
- **Conversations.** An agent can be sent several messages, and is reminded of what was said before.
- **Semantic memory.** Memories hold texts that agents search by meaning, and can add to after approval. The new `packages/memory` provides the tools. Google, OpenAI, Vercel AI Gateway and OpenAI-compatible endpoints can embed the texts.
- **Datasets and evaluation.** Datasets hold questions and checks: words in the answer, tools that must or must not be called, and criteria that another model judges. Results are compared with an earlier test. `pnpm evaluate` does this in CI.
- **User accounts.** People sign in to the dashboard, as members or admins. They join with links from `pnpm user invite`, the Users page or the Organization page. The dashboard no longer uses `AGENTWEAVE_API_KEY`.
- **Multi-agent workflows.** Workflows pass the answers of agents on to others, and run independent steps at the same time. A crashed worker does not stop them.
- **Agent builder and playground.** Agents can be built in the dashboard or over HTTP. They have drafts, published versions and a playground.
- **MCP servers.** Agents can use the tools of MCP servers with a Streamable HTTP endpoint. The new `packages/mcp` connects to them.
- **Tool permissions and human approval.** A tool call can be allowed, forbidden, or wait for a person. Only durable runs can wait.
- **Roles for API keys.** Existing keys have the role of a member, in the project `default`. Create keys with `--project <id>` for another project, or with `--admin` to manage everything.
- **Website.** The new `apps/web` presents the project, with a demo that replays recorded runs. The components it shares with the dashboard are in `packages/ui`.
- **Dashboard.** The new `apps/dashboard` starts agents, shows their steps and tool calls live, and lists past runs. Start it with `pnpm dashboard`.
- **Listing agents and executions.** The HTTP API has `GET /agents`, `GET /agents/:id` and `GET /executions`, which can be filtered by agent and status.
- **HTTP API.** The new `apps/api` starts agents, streams their events and cancels them. Streams can be continued after a lost connection. Callers need a key, made with `pnpm api-key create <name>`.
- **One place for agents, tools and providers.** `packages/registries` replaces `apps/worker/registries.ts`, and both the API and the worker use it.
- **Runs that survive a crash.** `DurableRuntime` hands executions to the new `apps/worker`, built on the Workflow SDK and PostgreSQL. If the worker dies, another one continues from the last saved step.
- **Interrupted tools.** Tools can set `onInterrupted: "retry"` to be run again after a crash. Otherwise the model is told that the call may or may not have taken effect. Tools also receive an `idempotencyKey`.
- **Attempts in the execution history.** `ExecutionStore` can record that interrupted work was started again, and refuses events from the process that was replaced.
- **Cancelling stops the work.** A durable run that is cancelled, from any process, aborts its model call or its tool's `abortSignal` in about a second.
- **Stuck runs are dealt with.** The worker starts executions whose application died before it could, and records `durable_run_lost` for those that the queue has lost.
- Custom `ExecutionStore` implementations need these new methods: `startAttempt`, `appendToAttempt`, `finishExecution`, `listStalledExecutions`, `requestApprovals`, `decideApproval`, `getApproval` and `listApprovals`. Execution records have the new fields `durable`, `unattended`, `projectId` and `cost`, and `listExecutions` can filter by the latter.
- PostgreSQL databases need `pnpm db:migrate`, which adds several tables and columns, and the extension [pgvector](https://github.com/pgvector/pgvector). The image in `docker-compose.yml` includes it. On your own server, install it first. The migration needs a user who may create extensions.

### Known limits

- There are no npm packages or Docker images yet. You run AgentWeave from a clone of the repository.
- The API, the worker and the dashboard are separate processes, and listen only on your own computer by default. To share the API or the dashboard, put a proxy that adds HTTPS in front. Never expose the worker, which has no access control.
- Runs of `ToolLoopRuntime` still stop with the process that started them. Use `DurableRuntime`, the HTTP API or the dashboard for runs that survive a crash.
- Prompts, tool inputs and tool outputs are stored as plain text.

## 0.1.0 — Foundation (2026-12-29)

The first version: run an agent with tools from TypeScript, and keep a record of what it did.

- **Monorepo.** pnpm workspaces and Turborepo, with linting, type checks, tests and CI.
- **`@agentweave/agent-core`.** Schemas for agent definitions, executions and execution events, the execution lifecycle, the `ExecutionStore` contract, and an in-memory store.
- **`@agentweave/providers`.** A model provider registry with Google Gemini, OpenAI, Anthropic, Vercel AI Gateway and OpenAI-compatible endpoints.
- **`@agentweave/tool-registry`.** Typed custom tools, a registry, and a first built-in tool, `calculator`.
- **`@agentweave/agent-runtime`.** `ToolLoopRuntime`, built on the AI SDK's `ToolLoopAgent`, with streaming events, step and time limits, and cancellation.
- **`@agentweave/database`.** PostgreSQL storage for agent versions, executions, events and tool invocations.
- **`examples/simple-agent`.** A command-line agent that uses all of the above.

### Known limits

- Executions run in the process that starts them. If it stops, they are not resumed and stay `running` in the database.
- There are no users, organizations or access control. Anyone who can reach the database can read every execution.
- Prompts, tool inputs and tool outputs are stored as plain text.
