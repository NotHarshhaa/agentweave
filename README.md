# AgentWeave

<p align="center">
  <strong>Open-source AI Agent Engineering Platform</strong>
</p>

<p align="center">
  Build. Orchestrate. Evaluate. Observe. Deploy.
</p>

<p align="center">
  An engineering platform for building, managing, orchestrating, and operating production-grade AI agents using Vercel AI SDK.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-5.x-blue?logo=typescript" alt="TypeScript" />
  <img src="https://img.shields.io/badge/AI%20Runtime-Vercel%20AI%20SDK-black?logo=vercel" alt="Vercel AI SDK" />
  <img src="https://img.shields.io/badge/Framework-Next.js-black?logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/License-MIT-green.svg" alt="MIT License" />
  <img src="https://img.shields.io/badge/Status-Under%20Development-orange" alt="Under Development" />
</p>

---

## Overview

**AgentWeave** is an open-source AI Agent Engineering Platform designed to simplify the complete lifecycle of agentic systems.

Building an AI agent is no longer just about connecting an LLM to a collection of tools.

Production-grade agentic systems require orchestration, execution management, memory, context engineering, security, observability, evaluation, reliability, and deployment infrastructure.

AgentWeave aims to bring these capabilities together in a unified engineering environment.

Built around **Vercel AI SDK**, AgentWeave is a TypeScript-first foundation for single-agent applications today, with multi-agent systems and enterprise-grade workflows planned.

The platform is designed to support both managed cloud deployments and self-hosted infrastructure.

## Project Status

AgentWeave is at **v0.1.0 — Foundation**. You can define an agent in TypeScript, give it tools, run it against a model provider, stream its events, and read its history back from PostgreSQL.

| Package | What it does today |
|---|---|
| `@agentweave/agent-core` | Schemas for agents, executions and events, the execution lifecycle, and an in-memory store |
| `@agentweave/providers` | Google Gemini, OpenAI, Anthropic, Vercel AI Gateway, and OpenAI-compatible endpoints |
| `@agentweave/tool-registry` | Typed custom tools, a registry, and a built-in calculator tool |
| `@agentweave/agent-runtime` | Runs agents with the AI SDK's `ToolLoopAgent`: streaming, step and time limits, cancellation |
| `@agentweave/database` | Stores agent versions, executions, events and tool invocations in PostgreSQL |

Everything else in this document describes where the project is going. In particular, there is no dashboard, HTTP API, authentication, multi-agent orchestration, MCP support, memory, evaluation or background worker yet. See the [changelog](CHANGELOG.md) for known limits and the [roadmap](#development-roadmap) for what comes next.

## Vision

Our vision is to make AI agent engineering more accessible, modular, observable, secure, and production-ready.

AgentWeave aims to become a unified platform where developers can:

- Design and configure intelligent agents.
- Build multi-agent orchestration systems.
- Integrate tools and MCP servers.
- Manage conversations, memory, and context.
- Execute agents through scalable runtimes.
- Implement human-in-the-loop workflows.
- Evaluate agent performance and reliability.
- Monitor executions, costs, and failures.
- Manage agent versions and deployments.
- Integrate agent capabilities into external applications.

**The goal is not another AI chatbot builder. It is an engineering platform for agentic systems.**

---

## Core Capabilities

> The following capabilities represent the platform roadmap. Individual modules will become available progressively as development advances.

### 1. Agent Engineering

A unified environment for creating and managing AI agents.

- Agent creation and configuration.
- System instruction management.
- Model and provider selection.
- Tool registration and configuration.
- Execution limits and policies.
- Agent version management.
- Reusable agent definitions.
- Agent execution playground.

### 2. Multi-Agent Orchestration

Design and execute workflows involving multiple specialized agents.

Supported orchestration patterns planned:

- Sequential orchestration.
- Parallel agent execution.
- Supervisor-worker architecture.
- Hierarchical agent systems.
- Agent handoffs.
- Conditional workflow execution.
- Human-in-the-loop orchestration.

### 3. Tool and MCP Integration

Connect agents with external systems and capabilities.

- Custom TypeScript tools.
- MCP server integration.
- Tool registry.
- Tool schema validation.
- Permission-controlled tool execution.
- Tool execution history.
- Integration configuration.
- Tool approval policies.

### 4. Memory and Context Engineering

Provide agents with persistent context and retrieval capabilities.

- Conversation history.
- Short-term memory.
- Long-term memory.
- Semantic memory retrieval.
- Vector search using pgvector.
- Context summarization.
- Conversation management.
- Memory lifecycle management.

### 5. Agent Runtime

A modular execution environment built around Vercel AI SDK.

- ToolLoopAgent execution.
- WorkflowAgent integration.
- Streaming responses.
- Tool execution lifecycle.
- Execution tracking.
- Runtime configuration.
- Error handling and retries.
- Execution budgets and timeouts.

### 6. Human-in-the-Loop

Introduce human oversight into autonomous workflows.

- Tool approval requests.
- Execution pause and resume.
- Approval and rejection.
- Sensitive action policies.
- Manual intervention.
- Approval history.

### 7. Agent Evaluation

Evaluate agent behavior and system reliability.

- Evaluation datasets.
- Test case management.
- Agent output evaluation.
- Tool execution evaluation.
- Trajectory evaluation.
- Regression testing.
- Benchmark comparisons.
- Evaluation history.

### 8. Agent Observability

Understand how agents behave during execution.

- Execution traces.
- Agent step visualization.
- Tool invocation tracking.
- Execution latency.
- Token consumption.
- Model usage.
- Cost tracking.
- Error analysis.
- OpenTelemetry integration.

### 9. Security and Governance

Build enterprise-oriented security controls.

- Role-based access control.
- Organization and project isolation.
- API key management.
- Secrets management.
- Tool execution policies.
- Audit logging.
- Tenant-level resource boundaries.
- Usage limits and budgets.

### 10. Deployment and Operations

Manage agent systems across different environments.

- Agent configuration versioning.
- Environment management.
- Deployment workflows.
- Docker support.
- Kubernetes support.
- Vercel deployment.
- Execution worker scaling.
- Configuration rollback.

---

## Architecture

AgentWeave follows a modular architecture with a clear separation between the control plane and execution plane.

The diagram shows the target architecture. v0.1.0 implements the agent runtime, tool execution, and PostgreSQL storage.

### High-Level Architecture

```mermaid
flowchart TB
    U["Developers and Users"]

    subgraph CP["CONTROL PLANE"]
        UI["Next.js Dashboard"]
        API["Platform API"]
        AM["Agent Management"]
        WM["Workflow Management"]
        TR["Tool and MCP Registry"]
        GOV["Security and Governance"]
    end

    subgraph EP["EXECUTION PLANE"]
        RT["Agent Runtime"]
        AO["Agent Orchestration"]
        AW["Agent Workers"]
        TE["Tool Executor"]
        MCP["MCP Gateway"]
    end

    subgraph DATA["DATA AND INFRASTRUCTURE"]
        PG[("PostgreSQL + pgvector")]
        RD[("Redis + BullMQ")]
        OT["OpenTelemetry"]
        OBJ["Object Storage"]
    end

    LLM["LLM Providers"]

    U --> UI
    UI --> API
    API --> AM
    API --> WM
    API --> TR
    API --> GOV

    API --> RT
    RT --> AO
    AO --> AW
    AW --> TE
    TE --> MCP

    RT --> LLM
    MCP --> LLM

    API --> PG
    RT --> PG
    RT --> RD
    AW --> RD
    RT --> OT
    API --> OBJ
```

### Architectural Principles

1. Modular monolith initially.
2. Independently scalable execution workers.
3. Database-backed execution persistence.
4. Provider-independent model integration.
5. Pluggable runtime adapters.
6. Versioned agent configurations.
7. Server-side security enforcement.
8. Portable deployment architecture.

---

## Technology Stack

v0.1.0 uses the AI SDK, TypeScript, Zod, PostgreSQL, Drizzle ORM, Vitest, Turborepo and pnpm. The rest is planned.

| Layer | Technology |
|---|---|
| Agent Framework | Vercel AI SDK |
| Language | TypeScript |
| Frontend | Next.js |
| UI Components | shadcn/ui |
| Styling | Tailwind CSS |
| Validation | Zod |
| Database | PostgreSQL |
| ORM | Drizzle ORM |
| Vector Search | pgvector |
| Cache | Redis |
| Background Jobs | BullMQ |
| Authentication | Auth.js |
| Agent Integrations | MCP |
| Observability | OpenTelemetry |
| Workflow Visualization | React Flow |
| Testing | Vitest, Playwright |
| Monorepo | Turborepo + pnpm |
| Containerization | Docker |
| Orchestration | Kubernetes |
| Deployment | Vercel and self-hosted infrastructure |

### AI Model Providers

AgentWeave is designed to support multiple model providers.

| Provider id | Provider | Environment variable |
|---|---|---|
| `google` | Google Gemini | `GOOGLE_GENERATIVE_AI_API_KEY` |
| `openai` | OpenAI | `OPENAI_API_KEY` |
| `anthropic` | Anthropic | `ANTHROPIC_API_KEY` |
| `gateway` | Vercel AI Gateway | `AI_GATEWAY_API_KEY` |
| `openai-compatible` | Any OpenAI-compatible endpoint, including local ones such as Ollama | `OPENAI_COMPATIBLE_BASE_URL` |

Any other AI SDK provider can be added with `registry.register("my-provider", provider)`.

---

## Project Structure

The project uses a TypeScript monorepo architecture.

```text
agentweave/
│
├── packages/
│   ├── agent-core/               # Agent definitions, lifecycle and store contract
│   ├── agent-runtime/            # Vercel AI SDK runtime
│   ├── providers/                # Model provider registry
│   ├── tool-registry/            # Custom tools
│   └── database/                 # PostgreSQL schema, migrations and store
│
├── examples/
│   └── simple-agent/             # Command-line agent with two tools
│
├── docker-compose.yml            # Local PostgreSQL
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
├── .env.example
├── CHANGELOG.md
├── LICENSE
└── README.md
```

Only `providers` and `agent-runtime` may import the AI SDK, which a lint rule enforces. `agent-core` depends on no other package.

Planned additions are `apps/` (web, worker, api, docs), more packages (orchestration, memory, evaluation, observability, security, queue, sdk, ui) and `infrastructure/`.

---

## Getting Started

### Prerequisites

- Node.js 22.12 or later
- pnpm 12
- Docker, or a PostgreSQL server of your own
- An API key for a model provider, or a local OpenAI-compatible server

### Install

```bash
git clone https://github.com/NotHarshhaa/agentweave.git
cd agentweave
pnpm install
cp .env.example .env
```

Set the API key for your provider in `.env`. The example uses Google Gemini unless you change `AGENTWEAVE_PROVIDER` and `AGENTWEAVE_MODEL`.

### Run the Example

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

### Use It in Code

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

The packages are not on npm yet, so for now this code has to live inside the workspace.

- An agent can call only the tools it lists, even if others are registered.
- Changing an agent's definition creates a new version of it. Each execution records the version it used.
- Agent failures do not throw. Check `status` (`completed`, `failed` or `cancelled`) and `error`.

### Develop

| Command | What it does |
|---|---|
| `pnpm check` | Builds, type-checks, tests and lints everything, as CI does |
| `pnpm test` | Runs the tests. They need no database server or API key |
| `pnpm format` | Formats the code |
| `pnpm db:generate` | Creates a migration after a change to the database schema |

Set `TEST_DATABASE_URL` to also run the database tests against a PostgreSQL server.

---

## Deployment

> Planned. v0.1.0 has no deployment setup.

AgentWeave aims to support two deployment models.

### Vercel Deployment

Designed for managed cloud deployments.

Components:

- Next.js application on Vercel.
- AI SDK model integrations.
- Vercel Workflow runtime for durable workflows.
- Managed PostgreSQL.
- Managed Redis.
- External object storage.

### Self-Hosted Deployment

Designed for private infrastructure and enterprise environments.

Components:

- Docker-based application deployment.
- Kubernetes-compatible execution workers.
- PostgreSQL and pgvector.
- Redis and BullMQ.
- S3-compatible storage.
- OpenTelemetry-based monitoring.

Both deployment models will use shared platform interfaces and agent definitions.

---

## Development Roadmap

AgentWeave is being developed incrementally.

### Phase 1 — Foundation

- [x] Monorepo initialization.
- [x] Shared TypeScript configuration.
- [x] Database architecture.
- [ ] Authentication and workspace management.
- [x] Model provider abstraction.
- [x] Agent definition schemas.

### Phase 2 — Agent Runtime

- [x] Vercel AI SDK integration.
- [x] ToolLoopAgent execution.
- [x] Streaming responses.
- [x] Custom tool registration.
- [x] Execution lifecycle.
- [x] Execution persistence.

### Phase 3 — Agent Engineering

- [ ] Agent builder.
- [ ] Agent playground.
- [ ] Agent configuration.
- [ ] Agent versioning.
- [ ] MCP integration.
- [ ] Tool permission management.

### Phase 4 — Orchestration

- [ ] Sequential execution.
- [ ] Parallel execution.
- [ ] Supervisor-worker patterns.
- [ ] Workflow execution.
- [ ] Human-in-the-loop.
- [ ] Durable execution adapters.

### Phase 5 — Memory and Evaluation

- [ ] Conversation persistence.
- [ ] Semantic memory.
- [ ] Context management.
- [ ] Evaluation datasets.
- [ ] Agent evaluation.
- [ ] Regression testing.

### Phase 6 — Observability and Governance

- [ ] Execution tracing.
- [ ] Token and cost tracking.
- [ ] OpenTelemetry integration.
- [ ] RBAC.
- [ ] Audit logging.
- [ ] Usage budgets.

### Phase 7 — Production Readiness

- [ ] Docker deployment.
- [ ] Kubernetes deployment.
- [ ] Vercel deployment.
- [ ] CI/CD automation.
- [ ] Security testing.
- [ ] Performance testing.
- [ ] Documentation.
- [ ] First stable release.

---

## Design Philosophy

AgentWeave follows these engineering principles:

**Modularity**

Every major capability should be independently reusable and maintainable.

**Developer Experience**

Developers should be able to build and integrate agents without depending on the visual dashboard.

**Observability by Design**

Agent executions should be inspectable, traceable, and measurable.

**Security First**

Tool execution, credentials, permissions, and tenant isolation must be enforced at the platform level.

**Provider Independence**

Applications should not be tightly coupled to a single LLM provider.

**Production Readiness**

Reliability, scalability, testing, and operational visibility are core engineering requirements.

**Open Source**

The platform should encourage contributions, integrations, and community-driven development.

---

## Contributing

Contributions are welcome!

Whether you want to improve agent execution, add model integrations, develop orchestration capabilities, enhance the dashboard, or improve documentation, your contributions are valuable.

### Contribution Process

1. Fork the repository.
2. Create a feature branch.
3. Implement your changes.
4. Add relevant tests.
5. Run linting and type checks.
6. Submit a pull request.

```bash
git checkout -b feature/your-feature

git add .

git commit -m "feat: add your feature"

git push origin feature/your-feature
```

Please follow the project's contribution guidelines and code quality standards.

---

## Community and Discussions

Use GitHub Issues for bug reports and feature requests.

Use GitHub Discussions for:

- Architecture discussions.
- Feature proposals.
- Integration ideas.
- Questions and community support.
- Contribution coordination.

---

## License

AgentWeave is released under the [MIT License](LICENSE).

You are free to use, modify, distribute, and build upon this project in accordance with the license terms.

---

## Acknowledgements

AgentWeave is built upon the work of the open-source developer ecosystem.

Special thanks to the maintainers and contributors of:

- [Vercel AI SDK](https://ai-sdk.dev/)
- [Next.js](https://nextjs.org/)
- [shadcn/ui](https://ui.shadcn.com/)
- [Drizzle ORM](https://orm.drizzle.team/)
- [BullMQ](https://bullmq.io/)
- [OpenTelemetry](https://opentelemetry.io/)
- [PostgreSQL](https://www.postgresql.org/)
- [pgvector](https://github.com/pgvector/pgvector)

---

<p align="center">
  <strong>AgentWeave</strong>
  <br/>
  Engineering the next generation of agentic systems.
  <br/><br/>
  <sub>Built for developers. Designed for production. Open for everyone.</sub>
</p>
