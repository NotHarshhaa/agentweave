# HTTP API

Manages and starts agents and workflows, streams their events, and records decisions about tool calls.
The [worker](../worker) runs them, so it must be running too. The [main README](../../README.md#http-api) shows how to start both.

## Keys

Every request except `GET /health` and those to `/auth` needs `Authorization: Bearer <key>`.

```bash
pnpm api-key create "My website"                  # prints the key once
pnpm api-key create --project support "Website"   # for another project than "default"
pnpm api-key create --admin "Setup script"        # for everything
pnpm api-key list
pnpm api-key revoke <id>
```

Only a hash of each key is stored. **A key can change and start every agent of its project, approve tool
calls, and read every execution**, so use it on your server and never in a browser. A revoked key is refused from the next
request on, but a stream that is already open continues until its execution ends.

## Projects

Agents, workflows, executions, conversations, memories and datasets belong to a project, and requests only
see those of one. An API key has a project of its own. Users and admins' keys can use several, and choose
with the header `X-AgentWeave-Project: <id>`. Without it, they use the project `default`. A project
that the caller may not use is answered like one that does not exist, with `project_not_found`.

Agents in code, MCP servers, model providers and prices are the same in every project.

## Agents

Agents are built in the dashboard or with the endpoints below. A new one is a draft until it is
published. Agents in [`packages/registries`](../../packages/registries/src/index.ts) cannot be changed
here. After changing that file, restart the API and the worker.

## Endpoints

| Request                              | Result                                                  |
| ------------------------------------ | ------------------------------------------------------- |
| `GET /api/v1/agents`                 | The agents that can be started, with their tools        |
| `GET /api/v1/agents/:id`             | One agent                                               |
| `GET /api/v1/executions`             | Executions, newest first, without `output`, `metadata` and history |
| `POST /api/v1/agents/:id/executions` | `202` with `executionId`, `status` and `streamUrl`      |
| `GET /api/v1/executions/:id/events`  | The events, as server-sent events                       |
| `POST /api/v1/executions/:id/cancel` | The execution, after cancelling it if it had not ended  |
| `GET /api/v1/executions/:id`         | The execution: `status`, `output`, `error`, `usage` and `cost` |
| `GET /api/v1/executions/:id/trace`   | What it did, as spans with their times                  |

### Building agents

| Request                               | Result                                                        |
| ------------------------------------- | ------------------------------------------------------------- |
| `POST /api/v1/agents`                 | Creates a draft from an agent definition                      |
| `GET`, `PUT /api/v1/agents/:id/draft` | Reads or replaces the draft                                   |
| `POST /api/v1/agents/:id/publish`     | Makes the draft the version that everyone uses                |
| `GET /api/v1/agents/:id/versions`     | All versions, with their definitions                          |
| `POST /api/v1/agents/:id/playground`  | Runs the draft                                                |
| `DELETE /api/v1/agents/:id`           | Deletes the agent. Its executions stay                        |
| `GET /api/v1/tools`, `/providers`     | What an agent can use                                         |

In a definition, `permissions` sets a tool to `allow`, `ask` or `deny`.

### Approvals

| Request                               | Result                                                        |
| ------------------------------------- | ------------------------------------------------------------- |
| `GET /api/v1/approvals`               | Tool calls that need or needed a decision. Filter by `status` |
| `POST /api/v1/approvals/:id/decision` | Decides, with `{ "approved": false, "reason": "..." }`        |

The first decision counts. The model is told about a rejection, and its reason.

### Workflows

| Request                                 | Result                                                 |
| --------------------------------------- | ------------------------------------------------------ |
| `GET`, `POST /api/v1/workflows`         | Lists or creates workflows                             |
| `GET`, `PUT`, `DELETE /api/v1/workflows/:id` | Reads, replaces or deletes one                    |
| `POST /api/v1/workflows/:id/runs`       | `202` with `runId`. Same body as for an execution      |
| `GET /api/v1/workflow-runs`, `/:id`     | Runs, with the execution of each step                  |
| `POST /api/v1/workflow-runs/:id/cancel` | Cancels the run and its executions                     |

```json
{
  "id": "article",
  "name": "Article",
  "steps": [
    { "id": "research", "agent": "researcher", "prompt": "Collect facts about {{input}}" },
    { "id": "write", "agent": "writer", "prompt": "Write an article from:\n{{steps.research}}" }
  ]
}
```

A step starts when all steps that its prompt mentions, or that `after` lists, are done. Steps that do not
wait for each other run at the same time. The last step's answer is the result. If a step fails, the run
fails.

### Conversations

| Request                                  | Result                                                         |
| ---------------------------------------- | -------------------------------------------------------------- |
| `GET`, `POST /api/v1/conversations`      | Lists them, or creates one from `{ "agentId": "..." }`         |
| `GET`, `DELETE /api/v1/conversations/:id` | Reads it with its messages, or deletes it. Its executions stay |
| `POST /api/v1/conversations/:id/messages` | `202` as for an execution. Send `{ "prompt": "..." }`         |

Each answer is an execution, which is given the latest messages and answers, up to 60,000 characters.
While the agent still answers, another message is refused with `conversation_busy`. The agent does not
remember messages that got no answer, or its tool calls.

### Memories

| Request                                       | Result                                                    |
| --------------------------------------------- | --------------------------------------------------------- |
| `GET`, `POST /api/v1/memories`                | Lists or creates memories                                 |
| `GET`, `DELETE /api/v1/memories/:id`          | Reads one with its latest 100 texts, or deletes it        |
| `POST /api/v1/memories/:id/entries`           | Adds a text: `{ "title": "...", "text": "..." }`          |
| `DELETE /api/v1/memories/:id/entries/:entryId` | Deletes a text                                           |
| `POST /api/v1/memories/:id/search`            | The passages closest in meaning to `{ "query": "..." }`   |

```json
{
  "id": "faq",
  "name": "Support answers",
  "description": "Answers to common questions about orders and refunds",
  "embedding": { "provider": "google", "modelId": "gemini-embedding-001" }
}
```

The description tells agents when to search. Give an agent the tools `memory__faq__search` and
`memory__faq__save`. Saving needs approval unless the agent allows it, because what is saved influences
later runs. Texts are sent to the embedding model, which cannot be changed later. A search compares the
query with every passage of the memory, which is exact, but slows down with hundreds of thousands of them.

### Evaluations

| Request                                      | Result                                                       |
| -------------------------------------------- | ------------------------------------------------------------ |
| `GET`, `POST /api/v1/datasets`               | Lists or creates datasets                                    |
| `GET`, `PUT`, `DELETE /api/v1/datasets/:id`  | Reads, replaces or deletes one                               |
| `POST /api/v1/datasets/:id/runs`             | Tests `{ "agentId": "...", "draft": false }`. `202` with `runId` |
| `GET /api/v1/evaluation-runs`, `/:id`        | Runs, with the result of each check. Filter by `datasetId`   |
| `GET /api/v1/evaluation-runs/:id/comparison` | What got worse or better. `?baseline=` names the other run   |
| `POST /api/v1/evaluation-runs/:id/cancel`    | Cancels the run and its executions                           |

```json
{
  "id": "support",
  "name": "Support questions",
  "judge": { "provider": "google", "modelId": "gemini-flash-latest" },
  "cases": [
    {
      "id": "late-refund",
      "input": { "prompt": "Where is my refund?" },
      "checks": [
        { "type": "contains", "value": "5 days" },
        { "type": "calls_tool", "tool": "memory__faq__search" },
        { "type": "judge", "criteria": "The answer is polite" }
      ]
    }
  ]
}
```

The other checks are `not_contains`, `equals` and `avoids_tool`. All checks of a case must pass.

- **Tools really run.** Only those that need approval do not, because nobody is there to give it. The
  call is refused, but `calls_tool` still counts it. So set tools with side effects to `ask`.
- **Comparisons** use the last run of the same agent that was no draft and gave a result for every case.
  Once a regression is in such a run, later ones no longer report it. `--min` still does.
- **Five executions** run at a time. If the provider's rate limit is lower, as on free plans, some cases
  can end with an error.

`pnpm evaluate <dataset> <agent>` does all of this from a terminal or CI, and `--help` lists its options.
It exits with 1 if a case got worse or fewer than `--min` percent pass, and with 2 if it could not test.

### Costs and budgets

| Request                                        | Result                                                      |
| ---------------------------------------------- | ----------------------------------------------------------- |
| `GET /api/v1/usage`                            | Costs, tokens, failures and times of the project, with its budgets. `?days=` is 30 by default |
| `GET /api/v1/organizations/:id/usage`          | The same for all projects of an organization                |
| `GET`, `POST /api/v1/organizations/:id/budgets` | Lists or creates budgets                                   |
| `PUT`, `DELETE /api/v1/organizations/:id/budgets/:budgetId` | Changes the `limit`, or deletes one            |
| `GET`, `PUT`, `DELETE /api/v1/prices`          | What models cost. Only for admins                           |

```json
{ "projectId": "support", "agentId": null, "period": "month", "limit": 50 }
```

- **Prices** are in US dollars per million tokens: `provider`, `modelId`, `inputPerMillion` and
  `outputPerMillion`. A new price counts from then on, and for earlier calls that had none.
- **Costs are estimates.** Cached tokens count like all others, and embeddings are not included. Calls
  without a price are missing from costs and budgets. `callsWithoutPrice` says how many there are.
- **Budgets** are checked before every model call. When one is used up, running executions fail with
  `budget_exhausted`, and new ones are refused with `409`. Executions that call a model at the same moment
  can each exceed the limit by one call. Days and months are in UTC.
- Without a `projectId`, a budget limits the whole organization, and only admins can change it.

### Organizations

| Request                                             | Result                                               |
| --------------------------------------------------- | ---------------------------------------------------- |
| `GET`, `POST /api/v1/organizations`                 | Lists those of the caller, or creates one            |
| `GET`, `PUT /api/v1/organizations/:id`              | Reads one with its projects and members, or renames it |
| `POST /api/v1/organizations/:id/projects`           | Creates a project: `{ "id": "support", "name": "Support" }` |
| `PUT /api/v1/organizations/:id/projects/:projectId` | Changes its `name`, or `archived`                    |
| `POST /api/v1/organizations/:id/members`            | Adds somebody who has an account: `{ "email": "...", "role": "member" }` |
| `PUT`, `DELETE /api/v1/organizations/:id/members/:userId` | Changes a role, or removes a member            |
| `GET /api/v1/audit-events`                          | Who changed what. Filter by `organizationId`, `projectId` and `action` |

There are two kinds of admins. Admins of the installation manage everything, and create organizations.
Admins of an organization manage its projects, members, invites, API keys and budgets, and read its audit log.

The audit log has no secrets, prompts or instructions. Starting executions and conversations,
sending messages and searching are not in it, because executions are a record of their own. If a change succeeded but could not be recorded,
the change stays, and the API's terminal shows the entry. For older entries, pass the last `id` as `before`.

### Accounts and MCP servers

Only admins can use `/users` and `/mcp-servers`. Admins of an organization can use `/invites` and
`/api-keys` for what belongs to it. `/auth/sign-in`, `/auth/join`
and `/auth/reset` return a session token, which works like a key for 30 days. After several wrong
passwords, sign-ins for that address are refused for a while.

A token for an MCP server comes from a variable in `.env` whose name starts with `AGENTWEAVE_MCP_`. The
API and the worker both need it. The tools are read when the server is added, and again only when an
admin updates them, so a server cannot change them unnoticed.

### Executions

Lists of agents never include their instructions. The list of executions accepts `agentId`, `status`,
`limit`, which is 50 by default and at most 100, and `unattended=false`, which leaves out evaluations.

Start an execution with this body, of at most 1 MiB. `metadata` is optional, and is stored with it.

```json
{ "input": { "prompt": "What is 17.5% of 2340?" }, "metadata": { "user": "42" } }
```

`input.history` can hold what was said before: a list of `{ "role": "user" or "assistant", "text": "..." }`.

Errors look like this:

```json
{ "error": { "code": "agent_not_found", "message": "There is no such agent." } }
```

### Streaming

Each message carries one stored event, and its `id` is the event's `sequence`:

```
event: agent.output.delta
data: {"id":"...","executionId":"...","sequence":3,"type":"agent.output.delta","timestamp":"...","data":{"step":1,"text":"409.5"}}
id: 3
```

- The stream starts at the first event and closes when the execution ends.
- After a lost connection, continue with the header `Last-Event-ID: 3`, or with `?after=3`. If nothing
  is left to send, the answer is `204`.
- Disconnecting does not cancel the execution.
- If a worker crashed, a step can start again. `agent.step.started` then has an `attempt`, and the text
  that this step had sent before no longer counts.

### Cancelling

The worker aborts the model call, and signals a running tool to stop, within about a second. If the
execution had already ended, nothing changes, so check `status` in the response.

## Operating it

- It listens on `127.0.0.1:3000`. Change that with `AGENTWEAVE_API_HOST` and `AGENTWEAVE_API_PORT`.
- It speaks plain HTTP, so put a proxy with HTTPS in front of it. Apart from sign-ins, it has no rate limits.
- A `POST` that is sent again starts a second execution.
- It can be restarted at any time without affecting executions. Clients reconnect to their streams.
