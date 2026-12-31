<p align="center">
  <img src="assets/logo.svg" alt="AgentWeave logo" width="96" height="96">
</p>

<h1 align="center">AgentWeave</h1>

<p align="center"><strong>Open-source AI Agent Engineering Platform</strong></p>

<p align="center">
  Build, orchestrate, evaluate, observe, and deploy production-grade AI agents.<br>
  Written in TypeScript, on the Vercel AI SDK.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-6.0-black?style=flat-square&labelColor=black&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/AI%20Runtime-Vercel%20AI%20SDK-black?style=flat-square&labelColor=black&logo=vercel" alt="Vercel AI SDK" />
  <img src="https://img.shields.io/badge/Framework-Next.js-black?style=flat-square&labelColor=black&logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/License-MIT-black?style=flat-square&labelColor=black" alt="MIT License" />
  <img src="https://img.shields.io/badge/Status-Under%20Development-black?style=flat-square&labelColor=black" alt="Under Development" />
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg">
    <img src="assets/banner-light.svg" alt="AgentWeave: build and run AI agents in TypeScript" width="100%">
  </picture>
</p>

## Overview

**AgentWeave** is an open-source AI Agent Engineering Platform designed to simplify the complete lifecycle of agentic systems.

Building an AI agent is no longer just about connecting an LLM to a collection of tools.

Production-grade agentic systems require orchestration, execution management, memory, context engineering, security, observability, evaluation, reliability, and deployment infrastructure.

AgentWeave brings these capabilities together in a unified engineering environment.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/ai-sdk-dark.svg">
  <img src="assets/ai-sdk-light.svg" alt="Built on the Vercel AI SDK. It talks to the models. AgentWeave runs the agents." width="100%">
</picture>

Built around **Vercel AI SDK**, AgentWeave provides a TypeScript-first foundation for creating single-agent applications, multi-agent systems, and enterprise-grade agent workflows.

The platform is designed to support both managed cloud deployments and self-hosted infrastructure.

### See it before you try it

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/approval-dark.webp">
  <img src="apps/web/public/screenshots/approval-light.webp" alt="Approval. The agent waits until a person approves the refund, or says why not." width="100%">
</picture>

The agent waits until a person approves the refund, or says why not. There are [pictures of every page](#screenshots) below.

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

> **Early development.** v0.2.0 is the first version with the HTTP API, the dashboard, multi-agent workflows, memory, evaluation, user accounts, cost tracking and tracing. See the [roadmap](#roadmap) and the [known limits](CHANGELOG.md#known-limits).

---

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/getting-started-dark.svg">
  <img src="assets/getting-started-light.svg" alt="Getting started: from a clone to your first agent in three steps" width="100%">
</picture>

## Getting started

AgentWeave runs on your own computer or server. There is nothing to sign up for. There are no npm packages or published Docker images yet, so Docker builds it from a clone of this repository.

You need:

- [Docker](https://docs.docker.com/get-started/get-docker/) with Docker Compose, which Docker Desktop includes
- [Git](https://git-scm.com/downloads), to get the code
- An API key for a [model provider](#model-providers), such as Google Gemini, or a local model

To change AgentWeave's code or write agents in TypeScript, [run it from source](#run-it-from-source) instead.

### 1. Get the code

```bash
git clone https://github.com/NotHarshhaa/agentweave.git
cd agentweave
cp .env.example .env
```

Open `.env` and enter your provider's API key. For Google Gemini, that is `GOOGLE_GENERATIVE_AI_API_KEY`. For another provider, also change `AGENTWEAVE_PROVIDER` and `AGENTWEAVE_MODEL`.

### 2. Start the platform

```bash
docker compose --profile platform up -d
```

The first start takes several minutes, because it builds the apps. This starts the database, creates its tables, and then starts the worker, the [HTTP API](#http-api) and the dashboard.

### 3. Create your account

```bash
docker compose exec api user invite admin
```

Open the link it prints and choose a password. Now you can run the built-in assistant, or build your own agent on the Agents page. The dashboard is on http://localhost:3001.

### Good to know

| To | Run |
|---|---|
| See what is running | `docker compose --profile platform ps -a` |
| Read the logs | `docker compose --profile platform logs -f` |
| Use a changed `.env`, or start again after a reboot | `docker compose --profile platform up -d` |
| Stop everything, and keep your data | `docker compose --profile platform down` |
| Create a key for the HTTP API | `docker compose exec api api-key create "My website"` |

- **Without `--profile platform`,** `docker compose up -d` starts only the database.
- **Inside a container, `localhost` is the container itself.** To reach a server on your computer, such as Ollama or an OpenTelemetry collector, write `host.docker.internal` instead, for example `OPENAI_COMPATIBLE_BASE_URL=http://host.docker.internal:11434/v1`. On Linux, that server must also listen on an address that containers can reach, not only on `127.0.0.1`.
- **Only your own computer can open the dashboard and the API.** To share them, put a proxy that adds HTTPS in front, as the [dashboard's README](apps/dashboard#security) says. Never publish the port of the worker, which has no access control.

### Run it from source

You need [Node.js](https://nodejs.org) 22.12 or later, [pnpm](https://pnpm.io/installation) 12, and Docker for the database, or your own PostgreSQL server with [pgvector](https://github.com/pgvector/pgvector). Stop the platform in Docker first if it is running, because both use the same ports. After [step 1](#1-get-the-code):

```bash
pnpm install
docker compose up -d      # Only the database
pnpm db:migrate
pnpm example "What is 17.5% of 2340?"
```

The last command runs an [example agent](examples/simple-agent) in your terminal. If it answers, your key works. `pnpm example:history` lists past runs.

Then run each of these in its own terminal, and leave them running:

```bash
pnpm worker       # Runs the agents
pnpm api          # The HTTP API, on http://localhost:3000
pnpm dashboard    # The dashboard, on http://localhost:3001
```

Create your account with `pnpm user invite admin`, in a fourth terminal.

### What to use when

| You want to | Use | Needs |
|---|---|---|
| Build and run agents in the browser | The [dashboard](#dashboard) | Steps 1 to 3 |
| Start agents from your own application, in any language | The [HTTP API](#http-api) | Steps 1 to 3 |
| Try an agent in the terminal | `pnpm example "..."` | [Source](#run-it-from-source) |
| Write agents and tools in TypeScript | The [packages](#packages), inside your clone | [Source](#run-it-from-source) |

### Updating

Back up your database first. With Docker:

```bash
git pull
docker compose --profile platform up -d --build
```

From source, stop the worker, the API and the dashboard, then:

```bash
git pull
pnpm install
docker compose up -d
pnpm db:migrate
```

Compare your `.env` with `.env.example` for new settings. From source, start the three processes again. The [changelog](CHANGELOG.md) says what changed.

---

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/capabilities-dark.svg">
  <img src="assets/capabilities-light.svg" alt="Core capabilities: what an agent needs, from tools to budgets" width="100%">
</picture>

## Core Capabilities

> The following capabilities represent the platform roadmap. Individual modules will become available progressively as development advances.

| # | Capability | Purpose | Includes |
|---|---|---|---|
| 1 | **Agent Engineering** | A unified environment for creating and managing AI agents | Agent creation and configuration, system instruction management, model and provider selection, tool registration and configuration, execution limits and policies, agent version management, reusable agent definitions, agent execution playground |
| 2 | **Multi-Agent Orchestration** | Design and execute workflows involving multiple specialized agents | Sequential orchestration, parallel agent execution, supervisor-worker architecture, hierarchical agent systems, agent handoffs, conditional workflow execution, human-in-the-loop orchestration |
| 3 | **Tool and MCP Integration** | Connect agents with external systems and capabilities | Custom TypeScript tools, MCP server integration, tool registry, tool schema validation, permission-controlled tool execution, tool execution history, integration configuration, tool approval policies |
| 4 | **Memory and Context Engineering** | Provide agents with persistent context and retrieval capabilities | Conversation history, short-term memory, long-term memory, semantic memory retrieval, vector search using pgvector, context summarization, conversation management, memory lifecycle management |
| 5 | **Agent Runtime** | A modular execution environment built around Vercel AI SDK | ToolLoopAgent execution, WorkflowAgent integration, streaming responses, tool execution lifecycle, execution tracking, runtime configuration, error handling and retries, execution budgets and timeouts |
| 6 | **Human-in-the-Loop** | Introduce human oversight into autonomous workflows | Tool approval requests, execution pause and resume, approval and rejection, sensitive action policies, manual intervention, approval history |
| 7 | **Agent Evaluation** | Evaluate agent behavior and system reliability | Evaluation datasets, test case management, agent output evaluation, tool execution evaluation, trajectory evaluation, regression testing, benchmark comparisons, evaluation history |
| 8 | **Agent Observability** | Understand how agents behave during execution | Execution traces, agent step visualization, tool invocation tracking, execution latency, token consumption, model usage, cost tracking, error analysis, OpenTelemetry integration |
| 9 | **Security and Governance** | Build enterprise-oriented security controls | Role-based access control, organization and project isolation, API key management, secrets management, tool execution policies, audit logging, tenant-level resource boundaries, usage limits and budgets |
| 10 | **Deployment and Operations** | Manage agent systems across different environments | Agent configuration versioning, environment management, deployment workflows, Docker support, Kubernetes support, Vercel deployment, execution worker scaling, configuration rollback |

---

## Architecture

AgentWeave is designed around a modular architecture with a clear separation between the control plane and execution plane.

### Planned Architecture

> This diagram shows the target design, not what you can run today. So far, the dashboard, HTTP API, agent runtime, worker, multi-agent workflows, semantic memory, evaluation, custom and MCP tools, model providers, governance, OpenTelemetry traces and PostgreSQL storage are built. Object storage is among the parts still to come. See the [roadmap](#roadmap).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg">
  <img src="assets/architecture-light.svg" alt="AgentWeave planned architecture. Users reach the Next.js dashboard and Platform API in the control plane, which starts agents in the execution plane. Both planes use the data and infrastructure layer, and the execution plane calls LLM providers." width="100%">
</picture>

<details>
<summary>View as a Mermaid diagram</summary>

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
    AW --> PG
    RT --> OT
    API --> OBJ
```

</details>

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

### Runs that survive a crash

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/crash-recovery-dark.svg">
  <img src="assets/crash-recovery-light.svg" alt="Six steps of a run. Worker A is killed during the third one. Worker B takes over, does that step again and finishes the rest. Saved steps do not run twice." width="100%">
</picture>

`ToolLoopRuntime` runs agents in your own process, so they stop when it does. `DurableRuntime` has the same methods but hands them to a separate [worker](apps/worker). If the worker is killed, a restarted or second one continues from the last saved step.

Start the worker with `pnpm worker`, then:

```typescript
import { DurableRuntime } from "@agentweave/agent-runtime";
import { connectWorkflow } from "@agentweave/agent-runtime/workflow";

const queue = connectWorkflow(process.env.DATABASE_URL!);
const runtime = new DurableRuntime({ store, providers, tools, startRun: queue.startRun, wakeRun: queue.wakeRun });

const id = await runtime.start({ agent, input: { prompt: "..." } }); // Returns at once.
```

- The worker must have the same providers and tools: add yours in [`packages/registries`](packages/registries/src/index.ts).
- A tool that was interrupted is not run again unless it sets `onInterrupted: "retry"`, because it may already have taken effect.
- `runtime.cancel(id)` works from any process. Within about a second the model call is aborted, and so is a running tool's `abortSignal`, so pass that on to whatever the tool waits for.
- `followExecution(store, id, { afterSequence })` streams a run's events from any process.

---

### HTTP API

Any application can start an agent over HTTP, stream its events and cancel it. If you [started the platform with Docker](#2-start-the-platform), it is running, and `docker compose exec api api-key create "My website"` prints a key. From source, start the worker first, because it creates the queue's tables:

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

Build agents in the dashboard, or add them in code in [`packages/registries`](packages/registries/src/index.ts). The endpoints are described in the [API's README](apps/api).

---

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/dashboard-dark.svg">
  <img src="assets/dashboard-light.svg" alt="Dashboard: watch every step live, and have the last word" width="100%">
</picture>

### Dashboard

Build agents and workflows, watch their steps and tool calls live, and approve what they want to do. With Docker, it is already on http://localhost:3001. From source, with the worker and the API running:

```bash
pnpm dashboard            # On http://localhost:3001
pnpm user invite admin    # Prints a link with which you create your account
```

- **Agents:** edit a draft, try it in the playground, then publish it as a new version. Runs keep the version they started with.
- **Approvals:** a tool can run freely, wait for a person, or be off limits. A waiting run survives restarts.
- **MCP servers:** add one by its address, and give its tools to your agents. They need approval unless the agent says otherwise.
- **Workflows:** pass the answers of some agents on to others. Steps that do not depend on each other run at the same time.
- **Conversations:** talk to an agent that remembers what was said before.
- **Memories:** keep texts that agents find by meaning, with pgvector. Agents can add to them if you approve.
- **Datasets:** test an agent with many questions before you publish a change, and see what got better or worse.
- **Traces:** see what a run did, how long each step took, and what it cost.
- **Usage and budgets:** follow the cost of agents and models, and stop runs when a budget is used up.
- **Organizations and projects:** give each team its own agents, runs and data, and its own admins.
- **Audit log:** see who changed what.

See the [dashboard's README](apps/dashboard).

#### Screenshots

The shop, its people and all numbers in these pictures are made up. Click a picture to enlarge it.

**Run**

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/home-dark.webp">
        <img src="apps/web/public/screenshots/home-light.webp" alt="New run. Pick an agent, give it a task, and see what ran last." width="100%">
      </picture>
      <br><strong>New run</strong><br>Pick an agent, give it a task, and see what ran last.
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/run-dark.webp">
        <img src="apps/web/public/screenshots/run-light.webp" alt="Run. Follow every step, and open a tool call to see what went in and out." width="100%">
      </picture>
      <br><strong>Run</strong><br>Follow every step, and open a tool call to see what went in and out.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/approval-dark.webp">
        <img src="apps/web/public/screenshots/approval-light.webp" alt="Approval. The agent waits until a person approves the refund, or says why not." width="100%">
      </picture>
      <br><strong>Approval</strong><br>The agent waits until a person approves the refund, or says why not.
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/approvals-dark.webp">
        <img src="apps/web/public/screenshots/approvals-light.webp" alt="All approvals. Everything that waits for a decision, in one place." width="100%">
      </picture>
      <br><strong>All approvals</strong><br>Everything that waits for a decision, in one place.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/conversation-dark.webp">
        <img src="apps/web/public/screenshots/conversation-light.webp" alt="Conversation. Talk to an agent that remembers what was said before." width="100%">
      </picture>
      <br><strong>Conversation</strong><br>Talk to an agent that remembers what was said before.
    </td>
  </tr>
</table>

**Build**

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/agents-dark.webp">
        <img src="apps/web/public/screenshots/agents-light.webp" alt="Agents. All agents of a project, with their models and tools." width="100%">
      </picture>
      <br><strong>Agents</strong><br>All agents of a project, with their models and tools.
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/builder-dark.webp">
        <img src="apps/web/public/screenshots/builder-light.webp" alt="Agent builder. Edit a draft and try it in the playground, then publish it as a new version." width="100%">
      </picture>
      <br><strong>Agent builder</strong><br>Edit a draft and try it in the playground, then publish it as a new version.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/workflow-editor-dark.webp">
        <img src="apps/web/public/screenshots/workflow-editor-light.webp" alt="Workflow editor. Choose who does what, and pass answers from one step to the next." width="100%">
      </picture>
      <br><strong>Workflow editor</strong><br>Choose who does what, and pass answers from one step to the next.
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/workflow-dark.webp">
        <img src="apps/web/public/screenshots/workflow-light.webp" alt="Workflow run. Two agents collect the facts, one writes the report, and one checks it." width="100%">
      </picture>
      <br><strong>Workflow run</strong><br>Two agents collect the facts, one writes the report, and one checks it.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/memory-dark.webp">
        <img src="apps/web/public/screenshots/memory-light.webp" alt="Memory. Texts that agents find by their meaning, and can add to if you approve." width="100%">
      </picture>
      <br><strong>Memory</strong><br>Texts that agents find by their meaning, and can add to if you approve.
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/mcp-dark.webp">
        <img src="apps/web/public/screenshots/mcp-light.webp" alt="MCP servers. Connect a server by its address, and give its tools to your agents." width="100%">
      </picture>
      <br><strong>MCP servers</strong><br>Connect a server by its address, and give its tools to your agents.
    </td>
  </tr>
</table>

**Check**

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/runs-dark.webp">
        <img src="apps/web/public/screenshots/runs-light.webp" alt="Runs. Every run, with its status, duration, tokens and cost." width="100%">
      </picture>
      <br><strong>Runs</strong><br>Every run, with its status, duration, tokens and cost.
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/trace-dark.webp">
        <img src="apps/web/public/screenshots/trace-light.webp" alt="Trace. Where the time went: model calls, tool calls, and waiting for a person." width="100%">
      </picture>
      <br><strong>Trace</strong><br>Where the time went: model calls, tool calls, and waiting for a person.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/dataset-dark.webp">
        <img src="apps/web/public/screenshots/dataset-light.webp" alt="Dataset. Questions for an agent, and what must be true of its answers." width="100%">
      </picture>
      <br><strong>Dataset</strong><br>Questions for an agent, and what must be true of its answers.
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/evaluation-dark.webp">
        <img src="apps/web/public/screenshots/evaluation-light.webp" alt="Test results. See what got better or worse since the last test." width="100%">
      </picture>
      <br><strong>Test results</strong><br>See what got better or worse since the last test.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/usage-dark.webp">
        <img src="apps/web/public/screenshots/usage-light.webp" alt="Usage. What agents and models cost, day by day." width="100%">
      </picture>
      <br><strong>Usage</strong><br>What agents and models cost, day by day.
    </td>
  </tr>
</table>

**Manage**

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/budgets-dark.webp">
        <img src="apps/web/public/screenshots/budgets-light.webp" alt="Budgets. Limit what an organization, a project or an agent may spend." width="100%">
      </picture>
      <br><strong>Budgets</strong><br>Limit what an organization, a project or an agent may spend.
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/prices-dark.webp">
        <img src="apps/web/public/screenshots/prices-light.webp" alt="Model prices. Enter what your models cost, and every run has a price." width="100%">
      </picture>
      <br><strong>Model prices</strong><br>Enter what your models cost, and every run has a price.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/organization-dark.webp">
        <img src="apps/web/public/screenshots/organization-light.webp" alt="Organization. Give each team its own project, and choose who may manage it." width="100%">
      </picture>
      <br><strong>Organization</strong><br>Give each team its own project, and choose who may manage it.
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/users-dark.webp">
        <img src="apps/web/public/screenshots/users-light.webp" alt="Users. Invite people, and choose what they may do." width="100%">
      </picture>
      <br><strong>Users</strong><br>Invite people, and choose what they may do.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/api-keys-dark.webp">
        <img src="apps/web/public/screenshots/api-keys-light.webp" alt="API keys. Let your own applications start agents." width="100%">
      </picture>
      <br><strong>API keys</strong><br>Let your own applications start agents.
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/screenshots/audit-dark.webp">
        <img src="apps/web/public/screenshots/audit-light.webp" alt="Audit log. Who changed what, and when." width="100%">
      </picture>
      <br><strong>Audit log</strong><br>Who changed what, and when.
    </td>
  </tr>
</table>

---

### Costs, budgets and traces

An admin enters what your models cost on the Model prices page, because prices change and depend on your contract. From then on, every run has a cost. Budgets limit what an organization, a project or an agent may spend per day or month. The worker checks them before each model call.

To send the traces of finished runs to an OpenTelemetry collector, Jaeger or a similar service, set its address in `.env` and restart the worker:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318    # With Docker: http://host.docker.internal:4318
```

Traces have names, times, token counts and error messages, but no prompts, answers or tool inputs. See the [worker's README](apps/worker#traces).

---

### Regression tests in CI

Create a dataset in the dashboard. Then let CI test an agent with it:

```bash
pnpm evaluate <dataset> <agent> --min 90
```

The command fails if a case that passed before does not pass now, or if fewer than 90% pass. It needs the worker, the API, and a key in `AGENTWEAVE_API_KEY`. See the [API's README](apps/api#evaluations).

---

### Model providers

| Provider id | Provider | Environment variable |
|---|---|---|
| `google` | Google Gemini | `GOOGLE_GENERATIVE_AI_API_KEY` |
| `openai` | OpenAI | `OPENAI_API_KEY` |
| `anthropic` | Anthropic | `ANTHROPIC_API_KEY` |
| `gateway` | Vercel AI Gateway | `AI_GATEWAY_API_KEY` |
| `openai-compatible` | Any OpenAI-compatible endpoint, including local ones such as Ollama | `OPENAI_COMPATIBLE_BASE_URL` |

The example uses Gemini unless you change `AGENTWEAVE_PROVIDER` and `AGENTWEAVE_MODEL`. Any other AI SDK provider can be added with `registry.register("my-provider", provider)`.

---

## Packages

| Package | Purpose |
|---|---|
| [`agent-core`](packages/agent-core) | Schemas for agents, executions and events, the execution lifecycle, and an in-memory store |
| [`agent-runtime`](packages/agent-runtime) | Runs agents with the AI SDK's `ToolLoopAgent`: streaming, step and time limits, cancellation. `DurableRuntime` hands them to the worker |
| [`providers`](packages/providers) | Model provider registry |
| [`tool-registry`](packages/tool-registry) | Typed custom tools and a built-in calculator |
| [`mcp`](packages/mcp) | Reads and calls the tools of MCP servers |
| [`observability`](packages/observability) | Turns the history of a run into a trace, and sends it to an OpenTelemetry collector |
| [`memory`](packages/memory) | Splits texts, finds them by meaning, and gives agents tools for both |
| [`database`](packages/database) | PostgreSQL schema, migrations, and the stores for executions, agents, workflows, conversations, memories, evaluations, organizations, budgets, costs and the audit log |
| [`registries`](packages/registries) | The agents, tools and providers of your deployment, shared by the API and the worker |
| [`api`](apps/api) | HTTP API: agents, workflows, conversations, memories, evaluations, approvals, organizations, budgets and accounts |
| [`dashboard`](apps/dashboard) | Web dashboard, built with Next.js, shadcn/ui and AI Elements |
| [`web`](apps/web) | Public website, with a demo that replays recorded runs |
| [`ui`](packages/ui) | Interface components shared by the dashboard and the website |
| [`worker`](apps/worker) | Runs durable executions, and resumes them after a crash |

Only `providers` and `agent-runtime` may import the AI SDK, which a lint rule enforces. The exception is the types that the AI Elements components in `ui` use.

---

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/roadmap-dark.svg">
  <img src="assets/roadmap-light.svg" alt="Roadmap: what is built, and what comes next" width="100%">
</picture>

## Roadmap

- [x] **Foundation:** agent schemas, runtime, model providers, custom tools, execution history
- [x] **Agent engineering:** HTTP API, API keys, dashboard, user accounts, agent builder and playground, MCP servers, tool permissions
- [x] **Orchestration:** background workers, durable execution, multi-agent workflows, human approval
- [x] **Memory and evaluation:** conversations, semantic memory, datasets, regression tests
- [x] **Observability and governance:** tracing, cost tracking, organizations and projects, audit logs, budgets
- [ ] **Deployment:** Docker Compose works, Kubernetes and Vercel are still to come

---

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
- [OpenTelemetry](https://opentelemetry.io/)
- [PostgreSQL](https://www.postgresql.org/)
- [pgvector](https://github.com/pgvector/pgvector)

---

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/footer-dark.svg">
  <img src="assets/footer-light.svg" alt="AgentWeave" width="100%">
</picture>

<p align="center">
  <strong>AgentWeave</strong>
  <br/>
  Engineering the next generation of agentic systems.
  <br/><br/>
  <sub>Built for developers. Designed for production. Open for everyone.</sub>
</p>
