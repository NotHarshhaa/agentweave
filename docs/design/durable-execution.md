# Durable runs and the execution history

Status: all three stages are built. Durable runs survive a crash, stop when they are cancelled, and are
started again or closed if the queue loses track of them.

A prototype, since replaced by [the worker](../../apps/worker), showed that a run on the Workflow SDK
survives a crash. It did not write to AgentWeave's own history. This document describes how durable
runs do that, so that `getExecution`, `listEvents` and `listToolInvocations` work the same for every
execution.

## Summary

- The steps of a durable run write events to `ExecutionStore` themselves, as they work. AgentWeave's
  history stays the only record that applications read. The Workflow SDK's tables are an internal
  detail that decides what to resume.
- Work that a crash interrupts is recorded as a new **attempt**. Nothing already in the history is
  changed or removed.
- The store decides which attempt is current and refuses writes from older ones.
- A tool that finished is not run again, even if the crash came before the SDK saved its result.
- A tool that was interrupted is run again only if it says that is safe.

## Requirements

1. `sequence` stays 1, 2, 3 and so on without gaps, and status is still derived from events.
2. A crash at any point leaves a history that is correct and ends in a terminal event.
3. The `AgentRuntime` interface does not change. `ToolLoopRuntime` stays for short runs in one process.
4. Agents stay data: a new agent needs no rebuild.

Human approval, multi-agent workflows and resuming a failed execution are out of scope.

## How it fits together

```mermaid
flowchart LR
  subgraph app[Application]
    runtime[DurableRuntime]
  end
  subgraph worker[apps/worker]
    workflow[runAgent workflow] --> steps[Model, tool and finish steps]
  end
  runtime -- "1. create the execution" --> store[(ExecutionStore)]
  runtime -- "2. start the run" --> queue[(Workflow SDK tables)]
  queue --> workflow
  steps -- "3. record attempts and events" --> store
  store -- "4. follow events" --> runtime
```

Both sides use one PostgreSQL server. The SDK keeps its tables in its own schemas.

The workflow is a small loop, the same for every agent:

```ts
for (let step = 1; step <= maxSteps; step++) {
  const reply = await modelStep(executionId, step, messages, remainingMs);
  if (reply.toolCalls.length === 0) return finish(executionId, reply);
  const results = await Promise.all(
    reply.toolCalls.map((call) => toolStep(executionId, step, call, remainingMs)),
  );
  // Add the reply and the results to messages, and subtract the time they took.
}
```

## Attempts

A step runs again if its process died, or if the SDK did not manage to save its result. The old
process may also still be alive: one that stalls for longer than the lock timeout loses its job to
another worker and then carries on. Two processes can therefore write for the same step.

The store settles this. Before doing any work, a step asks for an attempt:

```ts
interface ExecutionStore {
  // Existing methods are unchanged.

  /** Records that work begins, and says what happened to it before. */
  startAttempt(executionId: string, work: ModelWork | ToolWork): Promise<AttemptStart>;

  /** Appends events. Rejects if a newer attempt exists or the execution has ended. */
  appendToAttempt(attempt: Attempt, events: AttemptEventDraft[]): Promise<ExecutionEvent[]>;

  /** Records the terminal event. If the execution has already ended, returns it unchanged. */
  finishExecution(executionId: string, outcome: TerminalEvent): Promise<ExecutionRecord>;
}
```

All three take the lock on the execution's row that `appendEvents` takes today, and the store assigns
`sequence` under that lock. Callers no longer need to know the last sequence, which a restarted
process cannot.

`startAttempt` also records `execution.started` if the execution is still queued. For a tool call that
already has a result, it records nothing and returns that result.

If a call to `appendToAttempt` fails without an answer, the events may or may not be stored. The step
must start a new attempt instead of repeating the call.

### What readers see

`agent.step.started` and `tool.call.started` gain an optional `attempt`. When it is absent it means 1,
so existing history stays valid.

```text
4  agent.step.started    step 2
5  agent.output.delta    step 2  "The answer"
   (process killed)
6  agent.step.started    step 2  attempt 2
7  agent.output.delta    step 2  "It is 42"
8  agent.step.completed  step 2  "It is 42"
```

There is one new rule for readers: **when a step starts again, discard the text shown for it so far.**

Two more things differ from `ToolLoopRuntime`:

- `agent.step.completed` comes before the step's tool events instead of after them, because the
  model's reply must be saved before its tools run. Tool events carry `step`, so they can still be
  matched. It no longer means that the step's tools are done.
- If a model call finished but its result was not saved, the call is made again. The step then has two
  `agent.step.completed` events. The later one counts, and usage includes both, because both were
  billed. Usage of a call that was cut off is unknown and not counted.

## What happens after a crash

| The process dies                            | On recovery                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| after `createExecution`, before `start`     | the reconciler starts the run                                          |
| during a model call                         | the call is made again as a new attempt                                |
| after the reply is in our history, not in the SDK | the call is made again. None of its tools have run yet           |
| during a tool, before or after its effect   | depends on the tool, see below                                         |
| after a tool's result is in our history     | the recorded result is returned. The tool does not run                 |
| after the terminal event                    | nothing is left to do, and repeating the last step changes nothing     |

## Tools

When a tool step runs again and no result was recorded, nobody can know whether the effect happened.
The tool has to say what to do:

```ts
defineTool({ name: "calculator", onInterrupted: "retry" /* ... */ });
```

- `"fail"`, the default: record `tool.call.failed` with code `tool_interrupted`, and tell the model
  that the call may or may not have taken effect. The run continues.
- `"retry"`: run it again. This suits tools that only read, and tools that pass on the key below.

`ToolContext` gains `idempotencyKey`, made of the execution id, the step and the tool call id. The step
is needed because some providers reuse call ids from one step to the next.

### Why the save-first settings are required

By default the SDK starts a tool before the model reply that asked for it is saved. In the
prototype, 7 of the 10 recovered runs that were killed at the start of a tool repeated that model
call. A real model gives the repeated call **new tool call ids**, and perhaps different calls. The
key would not match, and an email could be sent twice.

The prototype did not show this because its stand-in model always returned the same ids. With
`WORKFLOW_RUN_AHEAD_DEPTH=0` and `WORKFLOW_TURBO=0`, none of the 8 runs killed during a tool
repeated a finished model call. The worker therefore refuses to start with any other values.

### Errors

By default the SDK runs a step up to 4 times when it throws. Today a failing tool runs once and the
model sees the error. To keep that, steps return tool and model errors as results. They throw only
when the store cannot be reached. A step that is interrupted 4 times ends the execution with
`agent.failed` and code `too_many_interruptions`.

## Time limits

`timeoutMs` defaults to 60 seconds, and recovery took 30 to 74 seconds in the prototype. If the limit
included downtime, most recovered runs would time out at once.

For durable runs it limits **working time**. Each step returns how long it took, and the loop subtracts
that from what is left. Tools that run in parallel count once, by the longest. Time spent on an
interrupted attempt is not counted, so 4 attempts limit it.

## Cancelling

`cancel` works from any process:

1. `finishExecution` records `execution.cancelled`. If the run finishes at the same moment, the row
   lock decides which came first.
2. A running step finds out when its next write is refused, or from a status check every second. It
   aborts the model call or the tool's `abortSignal`.
3. The workflow stops when its next `startAttempt` is refused.

`run.cancel()` is not enough, because it lets a running step finish. No separate signal is needed, and
a crash halfway through cancelling is harmless: the history already says cancelled.

## Starting, and keeping both records in step

Creating the execution and starting the run cannot share a transaction. Two things make that safe:

- `start` is called with the token `execution:<id>`. The SDK allows one run per token, so starting
  twice is harmless. The token is kept for a day after the run ends.
- A **reconciler** in every worker runs each minute (`AGENTWEAVE_RECONCILE_SECONDS`):

| It finds a durable execution that is                     | It                                              |
| -------------------------------------------------------- | ----------------------------------------------- |
| `queued` for over a minute                               | calls `start` again with the same token         |
| `queued`, but its SDK run has already ended              | records `agent.failed`, code `durable_run_lost` |
| `running` without news, and its SDK run has ended or is gone | records `agent.failed`, code `durable_run_lost` |
| `running` without news, but its SDK run is active        | leaves it alone                                 |

The last rule matters because recovery alone can take over a minute. The reconciler only looks at
durable executions. The column `executions.durable` tells them apart from `ToolLoopRuntime`'s.

A lost run is closed and not started again: its saved steps are gone, so it would begin from the start
and repeat its tools.

## Following a run

`stream` reads events with `listEvents(id, { afterSequence })` until a terminal event, checking about
4 times a second. The same function serves a client that reconnects with the last sequence it saw,
which is what a later API needs for `Last-Event-ID`. PostgreSQL's `LISTEN` and `NOTIFY` can replace the
checks later without changing the interface.

## Our own loop instead of `WorkflowAgent`

The prototype used `WorkflowAgent` from `@ai-sdk/workflow`. I recommend writing the loop above instead,
with the AI SDK's `streamText` making each model call:

| Needed for the history                  | `WorkflowAgent` 2.0.144                               | Own loop                     |
| --------------------------------------- | ----------------------------------------------------- | ---------------------------- |
| Step number inside each step            | not passed to the model or to tools                   | an argument                  |
| Time limit without downtime             | a fixed deadline for the whole run                    | the loop counts working time |
| Interruptions one model call survives   | 1, fixed                                              | our choice                   |
| Tool calls the model got wrong          | handled inside, so each needs an extra recording step | reported by `streamText`     |
| Same event mapping as `ToolLoopRuntime` | no, different stream parts                            | yes, shared code             |

The cost is that we maintain the loop, and add features such as approval ourselves. Approval needs our
own events and table in any case.

## Changes by package

| Package         | Change                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------ |
| `agent-core`    | `attempt` on two events, four store methods, more store contract tests                    |
| `database`      | Migration: `executions.current_step`, `tool_invocations.attempts`. `executions.durable` |
| `tool-registry` | `onInterrupted` and `idempotencyKey`                                                       |
| `agent-runtime` | `DurableRuntime`, and an event mapping shared with `ToolLoopRuntime`                       |
| `apps/worker`   | New: the workflow, its steps and the reconciler, built with Nitro                          |

Tools and providers run in the worker, so it needs the same registries as the application. Both import
them from one shared module, which also lets `DurableRuntime` reject an unknown tool before recording
anything, as `ToolLoopRuntime` does.

## Operating it

| Setting                                    | Value              | Why                                                       |
| ------------------------------------------ | ------------------ | --------------------------------------------------------- |
| `WORKFLOW_RUN_AHEAD_DEPTH`, `WORKFLOW_TURBO` | `0`              | Required, see above                                       |
| `WORKFLOW_POSTGRES_JOB_LOCK_STALE_SECONDS` | `30`               | Recovery in about a minute instead of about 8             |
| `WORKFLOW_POSTGRES_DEPLOYMENT_ID`          | the build's id     | Otherwise a deploy continues running executions on new code |
| `WORKFLOW_POSTGRES_DATA_RETENTION_DAYS`    | for example `7`    | The SDK also stores prompts and results, by default forever |

Old workers must stay up until their runs finish when a deployment id is set. The worker's workflow
route must not be reachable from outside, because the PostgreSQL backend does not authenticate it.

## Alternatives not chosen

- **Copy events from the SDK's stream or log into our history.** That needs another process, which must
  itself survive crashes, and ties our history to the SDK's internal format.
- **Use the SDK's tables as the history.** Applications would see two kinds of history, and lose agent
  versions and the shared store interface.
- **Redis and BullMQ, as in the original plan.** We would have to build saved steps, replay and
  recovery ourselves, and run another server.

## Decisions to confirm

1. **An interrupted tool is not run again unless it opts in.** The other default recovers more runs
   unaided, but a tool whose author forgot the setting could act twice.
2. **Our own loop instead of `WorkflowAgent`.** This departs from the original plan.
3. **`timeoutMs` counts working time, not downtime.** A recovered run can take longer than its limit
   on the clock.

## Building it

1. **Store:** attempts, refused writes and `finishExecution`, for both stores, with contract tests. No
   Workflow SDK involved.
2. **Worker and `DurableRuntime`:** the loop and its steps. The prototype's crash test moves here,
   gains a stand-in model that returns new tool call ids on every call, and checks the stored history.
3. **Cancelling, time limits and the reconciler,** each tested with a kill at its weakest point.

Each stage can be merged on its own. The prototype was deleted at the end of stage 2.

### What stage 2 changed in this design

- **Interruptions are counted by our own attempts, not by the SDK's retries.** Those also cover a
  database that cannot be reached, so they are set to 60, at least 5 seconds apart.
- **A replaced step throws, and never returns a result.** The SDK would otherwise accept a result
  from a process that has lost its work.
- **The application does not need the providers' API keys.** It only checks that the provider is known.
- **`DurableRuntime.start`** starts a run without following it, which `stream` cannot do.

### What stage 3 changed in this design

- **Every step checks its execution once a second,** also while a model streams, because a silent model
  writes nothing that could be refused.
- **A run that ended without recording an outcome is closed even if its execution is still `queued`.**
  Starting it again would do nothing, because its token is kept for a day.

### Proved by the crash test

- Cancelled model and tool calls are aborted in 1.1 to 1.6 seconds, and nothing follows them.
- A run that is cancelled while its worker is dead does not continue when a worker returns.
- An execution whose application died before starting it is run once, by the reconciler.
- An execution whose run has disappeared from the queue is recorded as failed.
- A worker that freezes for 60 seconds, is replaced, and then wakes up does no harm.
- An application that is not built with Nitro can start the workflow by its id.
- `start` with a token works together with the save-first settings, and starting twice is harmless.
- No finished model call is repeated, with a model that returns new tool call ids every time.

### Still to prove

- The speed cost of the save-first settings and of the extra writes.
- Behaviour with a real model provider, and on Linux.
