import { randomUUID } from "node:crypto";
import {
  agentDefinitionSchema,
  AgentWeaveError,
  executionInputSchema,
  toJsonValue,
} from "@agentweave/agent-core";
import type {
  AgentDefinition,
  ExecutionError,
  ExecutionEventDraft,
  ExecutionRecord,
  ExecutionStore,
  TokenUsage,
} from "@agentweave/agent-core";
import type { ModelProviderRegistry } from "@agentweave/providers";
import { ToolRegistry } from "@agentweave/tool-registry";
import { isStepCount, ToolLoopAgent } from "ai";
import type { LanguageModel, LanguageModelUsage, TextStreamPart, ToolSet } from "ai";
import { EventLog } from "../execution/event-log.js";
import { toAiSdkTools } from "./ai-sdk-tools.js";
import type {
  AgentExecutionRequest,
  AgentExecutionStream,
  AgentRuntime,
} from "../interfaces/runtime.js";

export interface ToolLoopRuntimeOptions {
  store: ExecutionStore;
  providers: ModelProviderRegistry;
  /** Tools that agents may refer to by name. */
  tools?: ToolRegistry;
}

export class ExecutionNotActiveError extends AgentWeaveError {
  constructor(executionId: string) {
    super("execution_not_active", `Execution "${executionId}" is not running in this runtime.`);
  }
}

/** Abort reason that marks an execution as cancelled rather than failed. */
class Cancellation {
  constructor(readonly reason: string) {}
}

interface Run {
  executionId: string;
  agent: AgentDefinition;
  model: LanguageModel;
  tools: ToolSet;
  prompt: string;
  log: EventLog;
  controller: AbortController;
}

type TerminalEvent = Extract<
  ExecutionEventDraft,
  { type: "agent.completed" | "agent.failed" | "execution.cancelled" }
>;

/**
 * Runs agents in this process with the AI SDK's ToolLoopAgent. Events are stored as they happen,
 * but an execution does not resume if the process stops: it stays "running" in the store.
 */
export class ToolLoopRuntime implements AgentRuntime {
  readonly #store: ExecutionStore;
  readonly #providers: ModelProviderRegistry;
  readonly #tools: ToolRegistry;
  readonly #active = new Map<
    string,
    { controller: AbortController; result: Promise<ExecutionRecord> }
  >();

  constructor({ store, providers, tools = new ToolRegistry() }: ToolLoopRuntimeOptions) {
    this.#store = store;
    this.#providers = providers;
    this.#tools = tools;
  }

  async execute(request: AgentExecutionRequest): Promise<ExecutionRecord> {
    const { result } = await this.stream(request);
    return result;
  }

  async stream(request: AgentExecutionRequest): Promise<AgentExecutionStream> {
    const agent = agentDefinitionSchema.parse(request.agent);
    const input = executionInputSchema.parse(request.input);
    const executionId = randomUUID();
    const model = this.#providers.resolve(agent.model);
    const tools = toAiSdkTools(this.#tools.resolve(agent.tools), executionId);

    const record = await this.#store.createExecution({
      id: executionId,
      agent,
      input,
      metadata: request.metadata ?? {},
    });

    const controller = new AbortController();
    const log = new EventLog(this.#store, record, (error) => controller.abort(error));
    const run: Run = {
      executionId,
      agent,
      model,
      tools,
      prompt: input.prompt,
      log,
      controller,
    };

    const { abortSignal } = request;
    const onAbort = () => controller.abort(new Cancellation("Cancelled by the caller"));
    if (abortSignal?.aborted) onAbort();
    abortSignal?.addEventListener("abort", onAbort, { once: true });

    const result = this.#run(run).finally(() => {
      abortSignal?.removeEventListener("abort", onAbort);
      this.#active.delete(executionId);
    });
    // Callers may read only the events, which report the same error.
    result.catch(() => {});
    this.#active.set(executionId, { controller, result });

    return { executionId, events: log.events, result };
  }

  async cancel(executionId: string, reason = "Cancelled"): Promise<void> {
    const active = this.#active.get(executionId);
    if (!active) throw new ExecutionNotActiveError(executionId);
    active.controller.abort(new Cancellation(reason));
    await active.result;
  }

  async #run(run: Run): Promise<ExecutionRecord> {
    const { agent, log, controller } = run;
    const { timeoutMs } = agent.execution;
    const timer = setTimeout(
      () =>
        controller.abort(
          new AgentWeaveError("timeout", `The execution exceeded its ${timeoutMs} ms time limit.`),
        ),
      timeoutMs,
    );

    let outcome: TerminalEvent;
    try {
      log.append({ type: "execution.started", data: { model: agent.model } });
      outcome = await runToolLoop(run);
    } catch (error) {
      outcome = failed(toExecutionError(error));
    } finally {
      clearTimeout(timer);
    }

    // An abort surfaces in different ways, so its reason decides the outcome.
    if (controller.signal.aborted && outcome.type !== "agent.completed") {
      const reason: unknown = controller.signal.reason;
      outcome =
        reason instanceof Cancellation
          ? { type: "execution.cancelled", data: { reason: reason.reason } }
          : failed(toExecutionError(reason));
    }
    log.append(outcome);
    return log.close();
  }
}

/** Runs the agent, recording events until it stops, and returns how it ended. */
async function runToolLoop({
  agent,
  model,
  tools,
  prompt,
  log,
  controller,
}: Run): Promise<TerminalEvent> {
  const { temperature, maxOutputTokens } = agent.model.settings ?? {};
  const loop = new ToolLoopAgent({
    model,
    instructions: agent.instructions,
    tools,
    stopWhen: isStepCount(agent.execution.maxSteps),
    ...(temperature === undefined ? {} : { temperature }),
    ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
    // The AI SDK logs errors to the console by default. Here they are recorded as events.
    onError: () => {},
  });
  const { stream } = await loop.stream({ prompt, abortSignal: controller.signal });

  let step = 0;
  let text = "";
  let error: ExecutionError | undefined;

  for await (const part of stream as AsyncIterable<TextStreamPart<ToolSet>>) {
    switch (part.type) {
      case "start-step":
        step += 1;
        text = "";
        log.append({ type: "agent.step.started", data: { step } });
        break;
      case "text-delta":
        text += part.text;
        log.append({ type: "agent.output.delta", data: { step, text: part.text } });
        break;
      case "tool-call":
        log.append({
          type: "tool.call.started",
          data: { ...toolCall(step, part), input: toJsonValue(part.input) },
        });
        break;
      case "tool-result":
        log.append({
          type: "tool.call.completed",
          data: { ...toolCall(step, part), output: toJsonValue(part.output) },
        });
        break;
      case "tool-error":
        log.append({
          type: "tool.call.failed",
          data: {
            ...toolCall(step, part),
            error: { code: "tool_error", message: errorMessage(part.error) },
          },
        });
        break;
      case "finish-step":
        log.append({
          type: "agent.step.completed",
          data: { step, text, finishReason: part.finishReason, usage: toTokenUsage(part.usage) },
        });
        break;
      case "error":
        error ??= toExecutionError(part.error);
        break;
      case "finish":
        if (error) break;
        if (part.stoppedBy === "stop-condition") {
          error = {
            code: "max_steps_exceeded",
            message: `The agent did not finish within ${agent.execution.maxSteps} steps.`,
          };
        } else if (part.finishReason === "error") {
          error = { code: "model_error", message: "The model stopped because of an error." };
        } else {
          return { type: "agent.completed", data: { text, finishReason: part.finishReason } };
        }
        break;
      default:
        break;
    }
  }

  return failed(error ?? { code: "model_error", message: "The model stream ended early." });
}

function toolCall(step: number, part: { toolCallId: string; toolName: string }) {
  return { step, toolCallId: part.toolCallId, toolName: part.toolName };
}

/** Providers may leave counts out. Those count as zero. */
function toTokenUsage(usage: LanguageModelUsage): TokenUsage {
  const inputTokens = usage.inputTokens ?? 0;
  const outputTokens = usage.outputTokens ?? 0;
  return {
    inputTokens,
    outputTokens,
    totalTokens: usage.totalTokens ?? inputTokens + outputTokens,
  };
}

function failed(error: ExecutionError): TerminalEvent {
  return { type: "agent.failed", data: { error } };
}

function toExecutionError(error: unknown): ExecutionError {
  return {
    code: error instanceof AgentWeaveError ? error.code : "model_error",
    message: errorMessage(error),
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : JSON.stringify(toJsonValue(error));
}
