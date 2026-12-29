# Durable execution prototype

Does an agent run survive when its process is killed? This prototype runs AgentWeave agents on the
[Workflow SDK](https://workflow-sdk.dev) with PostgreSQL, kills the process at chosen moments, and
checks what happens. It is an experiment, not part of the platform.

## Answer

**Yes.** Of 31 killed runs, 30 finished with the right answer, 30 to 74 seconds after the kill. The
other one was still running when an early version of the test stopped watching after 60 seconds.
The v0.1.0 runtime never recovers: its execution stays `running`.

| Killed                | v0.1.0 runtime     | Default settings                                      | Save-first settings             |
| --------------------- | ------------------ | ----------------------------------------------------- | ------------------------------- |
| during a model call   | not tested         | finishes; the tool before it ran again in 3 of 4 runs | finishes; only that call repeats |
| before a tool's effect | stays `running`   | finishes; a finished model call sometimes repeats     | finishes; nothing repeats       |
| after a tool's effect | not tested         | finishes; the effect happens twice                    | finishes; the effect happens twice |

With a second server already running, it takes over from the killed one.

## What this means for AgentWeave

- **Agents can stay data.** One workflow runs any `AgentDefinition`, using the existing provider
  and tool registries. A new agent needs no new workflow and no rebuild.
- **Use the save-first settings:** `WORKFLOW_RUN_AHEAD_DEPTH=0` and `WORKFLOW_TURBO=0`. By default
  the SDK starts the next step before the last one is saved, so a crash can repeat finished work.
  What this costs in speed was not measured.
- **Tools with side effects need an idempotency key.** No setting prevents a repeat when the process
  dies after the effect but before saving it. `executionId` and `toolCallId` were the same on both
  attempts here, but only because the stand-in model always returns the same ids. A real model gives a
  repeated call new ones, so the key is reliable only with the save-first settings. See the
  [design](../../docs/design/durable-execution.md#why-the-save-first-settings-are-required).
- **Recovery is not instant.** The test sets `WORKFLOW_POSTGRES_JOB_LOCK_STALE_SECONDS=30`. Without
  it, the documentation says recovery can take about 8 minutes. Some recoveries wait for a second
  check that runs about once a minute, and that interval has no setting.
- **The workflow route must not be public.** The PostgreSQL backend does not authenticate it.

## Not tested

- A real model provider. The model here is a local stand-in with fixed answers.
- Linux. All runs were on Windows.
- Cancelling, timeouts, and streaming output to a client across a crash.
- Writing AgentWeave's own execution events. This prototype keeps history only in the Workflow SDK's
  tables, so connecting it to `ExecutionStore` is the main open design question.
- A crash of PostgreSQL itself.

## Run it

`DATABASE_URL` must point to a PostgreSQL server where databases can be created. The test creates
databases named `agentweave_crash_test_*`, replacing any that exist, and drops them at the end. It
takes about 90 seconds.

```bash
pnpm install
pnpm turbo run build --filter="./packages/*"
cd prototypes/durable-execution
pnpm crash-test
```

"Model calls" is 4 without a repeat. "Effects" lists what the tool did, in order.
