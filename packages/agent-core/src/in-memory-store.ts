import { isDeepStrictEqual } from "node:util";
import type { AgentDefinition } from "./agent.js";
import { assertAttemptMayAppend, numberEvents, planAttempt } from "./attempts.js";
import type {
  Attempt,
  AttemptEventDraft,
  AttemptStart,
  AttemptWork,
  TerminalEventDraft,
} from "./attempts.js";
import { ExecutionNotFoundError } from "./errors.js";
import type { ExecutionEvent, ExecutionRecord, ToolInvocationRecord } from "./execution.js";
import { applyExecutionEvent, isTerminalStatus } from "./lifecycle.js";
import { DEFAULT_EXECUTION_LIMIT } from "./store.js";
import type { ExecutionFilter, ExecutionStore, NewExecution, StalledExecution } from "./store.js";

interface Entry {
  record: ExecutionRecord;
  events: ExecutionEvent[];
  tools: ToolInvocationRecord[];
}

/** Keeps executions in process memory. For tests and local experiments: history is lost on exit. */
export class InMemoryExecutionStore implements ExecutionStore {
  readonly #entries = new Map<string, Entry>();
  readonly #versions = new Map<string, AgentDefinition[]>();

  // Methods are async so that errors reject, as they do for stores that perform I/O.

  async createExecution(execution: NewExecution): Promise<ExecutionRecord> {
    if (this.#entries.has(execution.id)) {
      throw new Error(`Execution "${execution.id}" already exists.`);
    }
    const { id, agent, input, metadata, durable = false } = structuredClone(execution);
    const versions = this.#versions.get(agent.id) ?? [];
    if (!isDeepStrictEqual(versions.at(-1), agent)) versions.push(agent);
    this.#versions.set(agent.id, versions);

    const record: ExecutionRecord = {
      id,
      agentId: agent.id,
      agentVersion: versions.length,
      agent,
      status: "queued",
      input,
      output: null,
      error: null,
      metadata,
      durable,
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      lastSequence: 0,
      currentStep: null,
      createdAt: new Date(),
      startedAt: null,
      completedAt: null,
    };
    this.#entries.set(id, { record, events: [], tools: [] });
    return structuredClone(record);
  }

  async appendEvents(
    executionId: string,
    events: readonly ExecutionEvent[],
  ): Promise<ExecutionRecord> {
    return structuredClone(append(this.#entry(executionId), events));
  }

  async startAttempt(executionId: string, work: AttemptWork): Promise<AttemptStart> {
    const entry = this.#entry(executionId);
    const { start, events } = planAttempt(entry.record, work, findInvocation(entry, work));
    const timestamp = new Date().toISOString();
    append(
      entry,
      numberEvents(
        entry.record,
        events.map((event) => ({ ...event, timestamp })),
      ),
    );
    return structuredClone(start);
  }

  async appendToAttempt(
    attempt: Attempt,
    drafts: readonly AttemptEventDraft[],
  ): Promise<ExecutionEvent[]> {
    const entry = this.#entry(attempt.executionId);
    assertAttemptMayAppend(entry.record, attempt, findInvocation(entry, attempt.work), drafts);
    const events = numberEvents(entry.record, drafts);
    append(entry, events);
    return structuredClone(events);
  }

  async finishExecution(
    executionId: string,
    outcome: TerminalEventDraft,
  ): Promise<ExecutionRecord> {
    const entry = this.#entry(executionId);
    if (!isTerminalStatus(entry.record.status)) {
      const timestamp = new Date().toISOString();
      append(entry, numberEvents(entry.record, [{ ...outcome, timestamp }]));
    }
    return structuredClone(entry.record);
  }

  async getExecution(executionId: string): Promise<ExecutionRecord | null> {
    return structuredClone(this.#entries.get(executionId)?.record ?? null);
  }

  async listExecutions(filter: ExecutionFilter = {}): Promise<ExecutionRecord[]> {
    const records = [...this.#entries.values()]
      .map(({ record }) => record)
      .filter(
        (record) =>
          (filter.agentId === undefined || record.agentId === filter.agentId) &&
          (filter.status === undefined || record.status === filter.status),
      )
      .reverse()
      .slice(0, filter.limit ?? DEFAULT_EXECUTION_LIMIT);
    return structuredClone(records);
  }

  async listStalledExecutions(since: Date): Promise<StalledExecution[]> {
    return [...this.#entries.values()]
      .filter(({ record }) => record.durable && !isTerminalStatus(record.status))
      .map(({ record: { id, status, createdAt }, events }) => {
        const last = events.at(-1);
        return { id, status, lastNews: last ? new Date(last.timestamp) : createdAt };
      })
      .filter(({ lastNews }) => lastNews < since)
      .sort((a, b) => a.lastNews.getTime() - b.lastNews.getTime())
      .map(({ id, status }) => ({ id, status }));
  }

  async listEvents(
    executionId: string,
    { afterSequence = 0 }: { afterSequence?: number } = {},
  ): Promise<ExecutionEvent[]> {
    const events = this.#entries.get(executionId)?.events ?? [];
    return structuredClone(events.filter((event) => event.sequence > afterSequence));
  }

  async listToolInvocations(executionId: string): Promise<ToolInvocationRecord[]> {
    return structuredClone(this.#entries.get(executionId)?.tools ?? []);
  }

  #entry(executionId: string): Entry {
    const entry = this.#entries.get(executionId);
    if (!entry) throw new ExecutionNotFoundError(executionId);
    return entry;
  }
}

function append(entry: Entry, events: readonly ExecutionEvent[]): ExecutionRecord {
  // Validates the whole batch before changing anything.
  const record = events.reduce(applyExecutionEvent, entry.record);
  entry.record = record;
  for (const event of structuredClone(events)) {
    entry.events.push(event);
    applyToolEvent(entry.tools, event);
  }
  if (isTerminalStatus(record.status)) {
    for (const tool of entry.tools) {
      if (tool.status !== "running") continue;
      tool.status = "interrupted";
      tool.completedAt = record.completedAt;
    }
  }
  return record;
}

function findInvocation({ tools }: Entry, work: AttemptWork): ToolInvocationRecord | null {
  if (work.type === "model") return null;
  return findTool(tools, work) ?? null;
}

function findTool(
  tools: ToolInvocationRecord[],
  call: { step: number; toolCallId: string },
): ToolInvocationRecord | undefined {
  return tools.find(({ step, toolCallId }) => step === call.step && toolCallId === call.toolCallId);
}

function applyToolEvent(tools: ToolInvocationRecord[], event: ExecutionEvent): void {
  if (event.type === "tool.call.started") {
    const { attempt = 1, ...call } = event.data;
    if (attempt > 1) {
      const interrupted = findTool(tools, call);
      if (interrupted) interrupted.attempts = attempt;
      return;
    }
    tools.push({
      executionId: event.executionId,
      ...call,
      status: "running",
      attempts: 1,
      output: null,
      error: null,
      startedAt: new Date(event.timestamp),
      completedAt: null,
    });
    return;
  }
  if (event.type !== "tool.call.completed" && event.type !== "tool.call.failed") return;

  const tool = findTool(tools, event.data);
  if (!tool) return;
  tool.completedAt = new Date(event.timestamp);
  if (event.type === "tool.call.completed") {
    tool.status = "completed";
    tool.output = event.data.output;
  } else {
    tool.status = "failed";
    tool.error = event.data.error;
  }
}
