import {
  BudgetExhaustedError,
  ExecutionEndedError,
  ExecutionNotFoundError,
  isTerminalStatus,
  toJsonValue,
} from "@agentweave/agent-core";
import type {
  AgentDefinition,
  Attempt,
  AttemptEventDraft,
  BudgetGuard,
  ExecutionError,
  ExecutionRecord,
  ExecutionStore,
  JsonValue,
  TerminalEventDraft,
  ToolInvocationRecord,
} from "@agentweave/agent-core";
import type { ModelProviderRegistry } from "@agentweave/providers";
import { toolIdempotencyKey, toolPermission } from "@agentweave/tool-registry";
import type { AgentTool, ToolSource } from "@agentweave/tool-registry";
import { asSchema, dynamicTool, jsonSchema, streamText } from "ai";
import type { ModelMessage, TextStreamPart, ToolSet } from "ai";
import {
  errorMessage,
  modelSettings,
  toExecutionError,
  toTokenUsage,
} from "../adapters/ai-sdk-mapping.js";
import { EventWriter } from "../execution/event-writer.js";
import { watchExecution } from "./watch.js";
import { timeoutError } from "./loop.js";
import type {
  ApprovalStepResult,
  DurableLoopSteps,
  DurablePlan,
  DurableToolCall,
  ModelStepResult,
  StepEnded,
  StepFailed,
  ToolStepResult,
} from "./loop.js";

export interface DurableStepsOptions {
  store: ExecutionStore;
  providers: ModelProviderRegistry;
  /** The tools for all projects, or those of the given one. */
  tools: ToolSource | ((projectId: string) => ToolSource);
  /** Asked before every model call. Without it, there are no budgets. */
  budgets?: BudgetGuard;
}

/** How often the same work may start. After that, the work itself is probably what kills us. */
const MAX_ATTEMPTS = 4;

/** An event before the writer adds the time. */
type Draft = AttemptEventDraft extends infer Event
  ? Event extends unknown
    ? Omit<Event, "timestamp">
    : never
  : never;

/**
 * Does the work of a durable run and records it. Agent and tool errors are returned as results.
 * A step throws only if it must be tried again: the store cannot be reached, or another process has
 * taken over this work (`AttemptSupersededError`) and its result is the one that counts.
 */
export class DurableSteps implements DurableLoopSteps {
  readonly #store: ExecutionStore;
  readonly #providers: ModelProviderRegistry;
  readonly #toolsOf: (projectId: string) => ToolSource;
  readonly #budgets: BudgetGuard | undefined;

  constructor({ store, providers, tools, budgets }: DurableStepsOptions) {
    this.#store = store;
    this.#providers = providers;
    this.#toolsOf = typeof tools === "function" ? tools : () => tools;
    this.#budgets = budgets;
  }

  async load(executionId: string): Promise<DurablePlan | null> {
    const { status, input, agent } = await this.#execution(executionId);
    if (isTerminalStatus(status)) return null;
    return { ...input, ...agent.execution };
  }

  async callModel(
    executionId: string,
    step: number,
    messages: ModelMessage[],
    remainingMs: number,
  ): Promise<ModelStepResult> {
    const execution = await this.#execution(executionId);
    return endedAsResult(async () => {
      const exhausted = await this.#budgets?.findExhausted(execution.projectId, execution.agentId);
      if (exhausted) {
        const { code, message } = new BudgetExhaustedError(exhausted);
        return { status: "failed", error: { code, message } };
      }
      const start = await this.#store.startAttempt(executionId, { type: "model", step });
      if (start.status === "finished") throw new Error("A model call has no recorded outcome.");
      if (start.attempt.number > MAX_ATTEMPTS) return tooManyInterruptions("model call");
      return this.#streamReply(start.attempt, execution, messages, remainingMs);
    });
  }

  async requestApprovals(
    executionId: string,
    step: number,
    calls: DurableToolCall[],
  ): Promise<ApprovalStepResult> {
    return endedAsResult(async () => {
      const approvals = await this.#store.requestApprovals(
        executionId,
        step,
        calls.map(({ toolCallId, toolName, input }) => ({ toolCallId, toolName, input })),
      );
      return { status: "done", pending: approvals.some(({ status }) => status === "pending") };
    });
  }

  async callTool(
    executionId: string,
    step: number,
    call: DurableToolCall,
    remainingMs: number,
  ): Promise<ToolStepResult> {
    const { projectId, agent, unattended } = await this.#execution(executionId);
    return endedAsResult(async () => {
      const start = await this.#store.startAttempt(executionId, {
        type: "tool",
        step,
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        input: call.input,
      });
      if (start.status === "finished") return recordedResult(start.invocation);
      const { attempt } = start;

      const started = performance.now();
      const finish = async (
        outcome: { output: JsonValue } | { error: ExecutionError },
      ): Promise<ToolStepResult> => {
        const { toolCallId, toolName } = call;
        const fields = { step, toolCallId, toolName };
        const timestamp = new Date().toISOString();
        const isError = "error" in outcome;
        await this.#store.appendToAttempt(attempt, [
          isError
            ? { type: "tool.call.failed", timestamp, data: { ...fields, error: outcome.error } }
            : {
                type: "tool.call.completed",
                timestamp,
                data: { ...fields, output: outcome.output },
              },
        ]);
        const output = isError ? outcome.error.message : outcome.output;
        return { status: "done", output, isError, durationMs: elapsedMs(started) };
      };
      const fail = (code: string, message: string) => finish({ error: { code, message } });

      let tool: AgentTool;
      let input: unknown;
      try {
        // The model may ask for a tool that the agent does not have, or send the wrong input.
        if (!agent.tools.includes(call.toolName)) {
          return await fail("tool_error", `There is no tool named "${call.toolName}".`);
        }
        tool = (await this.#toolsOf(projectId).resolve([call.toolName]))[0]!;
        const parsed = await tool.inputSchema.safeParseAsync(call.input);
        if (!parsed.success) {
          return await fail(
            "tool_error",
            `Invalid input for tool ${call.toolName}: ${parsed.error.message}`,
          );
        }
        input = parsed.data;

        // Checked here too, right before the call, so that nothing else has to be trusted.
        const permission = toolPermission(agent, tool);
        if (permission === "deny") {
          return await fail("tool_denied", `The agent may not use ${call.toolName}.`);
        }
        if (permission === "ask" && unattended) {
          return await fail(
            "tool_rejected",
            "This call needs a person's approval, but nobody is there to decide, so it was not made.",
          );
        }
        if (permission === "ask") {
          const approvals = await this.#store.listApprovals({ executionId, limit: 10_000 });
          const approval = approvals.find(
            (other) => other.step === step && other.toolCallId === call.toolCallId,
          );
          if (approval?.status !== "approved") {
            const reason = approval?.reason ? ` Their reason: ${approval.reason}` : "";
            return await fail(
              "tool_rejected",
              `A person did not approve this call, so it was not made.${reason}`,
            );
          }
        }
      } catch (error) {
        return fail("tool_error", errorMessage(error));
      }

      if (attempt.number > 1 && tool.onInterrupted !== "retry") {
        return fail(
          "tool_interrupted",
          "The process stopped during this call. It may or may not have taken effect, and it was not repeated.",
        );
      }
      if (attempt.number > MAX_ATTEMPTS) return tooManyInterruptions(`tool "${tool.name}"`);

      const watch = watchExecution(this.#store, executionId, remainingMs);
      const { signal: abortSignal } = watch;
      let output: JsonValue;
      try {
        const { toolCallId } = call;
        const idempotencyKey = toolIdempotencyKey(executionId, step, toolCallId);
        const context = { executionId, toolCallId, idempotencyKey, abortSignal };
        // In a promise, so that a tool that throws at once is no different.
        const result = Promise.resolve().then(() => tool.execute(input, context));
        output = toJsonValue(await Promise.race([result, rejectOnAbort(abortSignal)]));
      } catch (error) {
        // The tool may ignore the signal. The run goes on without it either way.
        if (watch.stopped === "ended") return { status: "ended" };
        if (watch.stopped === "timeout") return timedOut(agent);
        return fail("tool_error", errorMessage(error));
      } finally {
        watch.close();
      }
      return finish({ output });
    });
  }

  async finish(executionId: string, outcome: TerminalEventDraft): Promise<void> {
    await this.#store.finishExecution(executionId, outcome);
  }

  async #streamReply(
    attempt: Attempt,
    { projectId, agent, unattended }: ExecutionRecord,
    messages: ModelMessage[],
    remainingMs: number,
  ): Promise<ModelStepResult> {
    const { step } = attempt.work;
    const started = performance.now();
    const watch = watchExecution(this.#store, attempt.executionId, remainingMs);
    const writer = new EventWriter<Draft>(
      async (events) => void (await this.#store.appendToAttempt(attempt, events)),
      () => watch.abort(),
    );

    const allowedTools = (await this.#toolsOf(projectId).resolve(agent.tools)).filter(
      (tool) => toolPermission(agent, tool) !== "deny",
    );
    const toolCalls: DurableToolCall[] = [];
    let text = "";
    let finishReason: string | undefined;
    let replies: ModelMessage[] = [];
    let error: ExecutionError | undefined;
    try {
      const reply = streamText({
        model: this.#providers.resolve(agent.model),
        instructions: agent.instructions,
        messages,
        tools: await describeTools(allowedTools),
        ...modelSettings(agent),
        abortSignal: watch.signal,
        // The AI SDK logs errors to the console by default. Here they become the run's outcome.
        onError: () => {},
      });
      for await (const part of reply.stream as AsyncIterable<TextStreamPart<ToolSet>>) {
        if (part.type === "text-delta") {
          text += part.text;
          writer.append({ type: "agent.output.delta", data: { step, text: part.text } });
        } else if (part.type === "tool-call") {
          const { toolCallId, toolName } = part;
          const input = toJsonValue(part.input);
          const tool = allowedTools.find(({ name }) => name === toolName);
          // Nobody should have to decide about a call that cannot be made anyway.
          const needsApproval =
            tool !== undefined &&
            !unattended &&
            toolPermission(agent, tool) === "ask" &&
            (await tool.inputSchema.safeParseAsync(input)).success;
          toolCalls.push({ toolCallId, toolName, input, ...(needsApproval && { needsApproval }) });
        } else if (part.type === "finish-step") {
          finishReason = part.finishReason;
          const usage = toTokenUsage(part.usage);
          writer.append({
            type: "agent.step.completed",
            data: { step, text, finishReason, usage },
          });
        } else if (part.type === "error") {
          error ??= toExecutionError(part.error);
        }
      }
      if (!error && finishReason !== undefined) {
        // Results that the AI SDK made up for calls it could not accept are left out: those calls
        // go through a tool step like all others, which records them.
        replies = (await reply.responseMessages).filter(({ role }) => role === "assistant");
      }
    } catch (cause) {
      error ??= toExecutionError(cause);
    } finally {
      watch.close();
    }

    await writer.settle();
    if (writer.failure) throw writer.failure.cause;
    if (watch.stopped === "ended") return { status: "ended" };
    if (watch.stopped === "timeout" && finishReason === undefined) return timedOut(agent);
    if (error) return { status: "failed", error };
    if (finishReason === undefined) return modelError("The model stream ended early.");
    if (finishReason === "error") return modelError("The model stopped because of an error.");
    const durationMs = elapsedMs(started);
    return { status: "done", messages: replies, toolCalls, text, finishReason, durationMs };
  }

  async #execution(executionId: string): Promise<ExecutionRecord> {
    const execution = await this.#store.getExecution(executionId);
    if (!execution) throw new ExecutionNotFoundError(executionId);
    return execution;
  }
}

/** Tools as the model sees them. They have no `execute`, so the AI SDK returns the calls to us. */
async function describeTools(tools: readonly AgentTool[]): Promise<ToolSet> {
  const entries = tools.map(async ({ name, description, inputSchema, jsonSchema: given }) => {
    // Without validation: the tool step does that, on the input that the history shows.
    const schema = jsonSchema(given ?? (await asSchema(inputSchema).jsonSchema));
    return [name, dynamicTool({ description, inputSchema: schema })] as const;
  });
  return Object.fromEntries(await Promise.all(entries));
}

async function endedAsResult<T>(work: () => Promise<T>): Promise<T | StepEnded> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ExecutionEndedError) return { status: "ended" };
    throw error;
  }
}

function recordedResult({ status, output, error }: ToolInvocationRecord): ToolStepResult {
  const isError = status !== "completed";
  return {
    status: "done",
    output: isError ? (error?.message ?? "The tool failed.") : output,
    isError,
    durationMs: 0,
  };
}

function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(new Error("Aborted")), { once: true });
  });
}

function timedOut(agent: AgentDefinition): StepFailed {
  return { status: "failed", error: timeoutError(agent.execution.timeoutMs) };
}

function modelError(message: string): StepFailed {
  return { status: "failed", error: { code: "model_error", message } };
}

function tooManyInterruptions(what: string): StepFailed {
  return {
    status: "failed",
    error: {
      code: "too_many_interruptions",
      message: `The process stopped ${MAX_ATTEMPTS} times during the same ${what}.`,
    },
  };
}

function elapsedMs(since: number): number {
  return Math.round(performance.now() - since);
}
