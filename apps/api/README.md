# HTTP API

Manages and starts agents and workflows, streams their events, and records decisions about tool calls.
The [worker](../worker) runs them, so it must be running too. The [main README](../../README.md#http-api) shows how to start both.

## Keys

Every request except `GET /health` and those to `/auth` needs `Authorization: Bearer <key>`.

```bash
pnpm api-key create "My website"   # prints the key once. Add --admin for an admin's key
pnpm api-key list
pnpm api-key revoke <id>
```

Only a hash of each key is stored. **A key can change and start every agent, approve tool calls,
and read every execution**, so use it on your server and never in a browser. A revoked key is refused from the next
request on, but a stream that is already open continues until its execution ends.

## Agents

Agents are built in the dashboard or with the endpoints below. A new one is a draft until it is
published. Agents in [`packages/registries`](../../packages/registries/src/index.ts) cannot be changed
here. After changing that file, restart the API and the worker.

## Endpoints

| Request                              | Result                                                  |
| ------------------------------------ | ------------------------------------------------------- |
| `GET /api/v1/agents`                 | The agents that can be started, with their tools        |
| `GET /api/v1/agents/:id`             | One agent                                               |
| `GET /api/v1/executions`             | Executions, newest first, without `output` and `metadata` |
| `POST /api/v1/agents/:id/executions` | `202` with `executionId`, `status` and `streamUrl`      |
| `GET /api/v1/executions/:id/events`  | The events, as server-sent events                       |
| `POST /api/v1/executions/:id/cancel` | The execution, after cancelling it if it had not ended  |
| `GET /api/v1/executions/:id`         | The execution: `status`, `output`, `error` and `usage`  |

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

### Accounts and MCP servers

Only admins can use `/users`, `/invites`, `/api-keys` and `/mcp-servers`. `/auth/sign-in`, `/auth/join`
and `/auth/reset` return a session token, which works like a key for 30 days. After several wrong
passwords, sign-ins for that address are refused for a while.

A token for an MCP server comes from a variable in `.env` whose name starts with `AGENTWEAVE_MCP_`. The
API and the worker both need it. The tools are read when the server is added, and again only when an
admin updates them, so a server cannot change them unnoticed.

### Executions

Lists of agents never include their instructions. The list of executions accepts `agentId`, `status` and
`limit`, which is 50 by default and at most 100.

Start an execution with this body, of at most 1 MiB. `metadata` is optional, and is stored with it.

```json
{ "input": { "prompt": "What is 17.5% of 2340?" }, "metadata": { "user": "42" } }
```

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
