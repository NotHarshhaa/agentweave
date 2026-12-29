# Changelog

## Unreleased

- **Attempts in the execution history.** `ExecutionStore` can record that interrupted work was started again, and refuses events from the process that was replaced. This prepares for runs that survive a crash. No runtime uses it yet.
- Custom `ExecutionStore` implementations need three new methods: `startAttempt`, `appendToAttempt` and `finishExecution`.
- PostgreSQL databases need `pnpm db:migrate`, which adds two columns.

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
