# Worker

Runs durable agent executions, workflows and evaluations. If it is killed, a restarted or second worker continues them from the
last saved step.

```bash
pnpm db:migrate   # AgentWeave's tables
pnpm worker       # builds, creates the queue's tables, and starts on port 3070
```

It reads `DATABASE_URL` and the providers' API keys from `.env`. Applications start runs with
`DurableRuntime`, as the [main README](../../README.md#runs-that-survive-a-crash) shows, or through the
[HTTP API](../api).

## Adding providers and tools

Add them in [`packages/registries`](../../packages/registries/src/index.ts) and restart the worker and
the API.

A tool says what happens if the worker dies while it runs, when nobody can know whether it took
effect:

- `onInterrupted: "fail"`, the default: it is not run again. The model is told that the call may or
  may not have taken effect.
- `onInterrupted: "retry"`: it is run again. Use this for tools that only read, or that pass
  `idempotencyKey` to a service that ignores repeats.

## Budgets

Before each model call, the worker checks the [budgets](../api#costs-and-budgets) that apply. If one is
used up, the execution fails with `budget_exhausted`. A call that has started is not stopped.

## Traces

If `OTEL_EXPORTER_OTLP_ENDPOINT` is set, the worker sends a trace of every execution once it has ended, as
JSON over HTTP. The [other standard variables](https://opentelemetry.io/docs/specs/otel/protocol/exporter/)
for the endpoint and headers work too, and so do `OTEL_SERVICE_NAME` and `OTEL_SDK_DISABLED`.

To try it with [Jaeger](https://www.jaegertracing.io), which then shows the traces on `http://localhost:16686`:

```bash
docker run --rm -p 16686:16686 -p 4318:4318 jaegertracing/jaeger
```

- Model and tool calls have the names of OpenTelemetry's conventions for generative AI. **Prompts, answers
  and tool inputs are left out,** but error messages are not, and those of your tools could contain data.
- The trace's id is the execution's id without dashes.
- If the collector does not answer, the worker tries again for executions of the last 24 hours. A trace
  can arrive twice, with the same ids.

## Waiting for people

An execution whose tool needs approval waits without using the worker, for as long as it takes. The time
does not count towards its time limit. The decision is stored first, so it is not lost if the worker is
down.

## Operating it

- **Keep its port private.** The workflow route runs whatever it is sent, without authentication. The
  worker listens on `127.0.0.1` unless you set `HOST`.
  In Docker, that is only its own container, so not even the API's container can reach it.
- **Start it with `start.mjs`.** This sets what recovery depends on, and refuses unsafe values.
- **Recovery took 25 to 58 seconds** in the crash test. `WORKFLOW_POSTGRES_JOB_LOCK_STALE_SECONDS`,
  30 by default here, must be the same for every worker.
- **Stuck executions** are looked for every 60 seconds, or `AGENTWEAVE_RECONCILE_SECONDS`. One that was
  never started is started. One that the queue has lost fails with the code `durable_run_lost`, and is
  not run again, because that would repeat its tools.
- **Before deploying a changed worker,** let its runs finish, or set
  `WORKFLOW_POSTGRES_DEPLOYMENT_ID` to a build id, for the application too, and keep the old worker up
  until its runs are done.
- The queue keeps its own copy of prompts and results. `WORKFLOW_POSTGRES_DATA_RETENTION_DAYS`
  deletes it after a number of days.

## Crash test

```bash
pnpm worker:crash-test
```

Kills or freezes workers, cancels runs and loses them at chosen moments, and checks the outcome, the side effects and the stored
history. It takes about two minutes. `DATABASE_URL` must point to a server where databases can be
created: it creates and drops ones named `agentweave_crash_test_*`.
