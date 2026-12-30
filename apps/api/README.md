# HTTP API

Starts agents, streams their events and cancels them. The [worker](../worker) runs them, so it must be
running too. The [main README](../../README.md#http-api) shows how to start both.

## Keys

Every request except `GET /health` needs `Authorization: Bearer <key>`.

```bash
pnpm api-key create "My website"   # prints the key once
pnpm api-key list
pnpm api-key revoke <id>
```

Only a hash of each key is stored. **A key can start every agent, and read and cancel every
execution**, so use it on your server and never in a browser. A revoked key is refused from the next
request on, but a stream that is already open continues until its execution ends.

## Agents

Add agents in [`packages/registries`](../../packages/registries/src/index.ts), then restart the API and
the worker. Callers choose one by id. They cannot change its instructions, model or tools.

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

Agents never include their instructions. The list of executions accepts `agentId`, `status` and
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
- It speaks plain HTTP, so put a proxy with HTTPS in front of it. It has no rate limits.
- A `POST` that is sent again starts a second execution.
- It can be restarted at any time without affecting executions. Clients reconnect to their streams.
