import { randomUUID } from "node:crypto";
import {
  agentDefinitionSchema,
  BudgetExhaustedError,
  executionInputSchema,
} from "@agentweave/agent-core";
import type {
  AgentDefinition,
  AgentDefinitionInput,
  ApprovalDecision,
  ApprovalRecord,
  BudgetRecord,
  ExecutionRecord,
  ExecutionStore,
} from "@agentweave/agent-core";
import { UnknownProviderError } from "@agentweave/providers";
import type { ModelProviderRegistry } from "@agentweave/providers";
import { ToolRegistry } from "@agentweave/tool-registry";
import type { ToolSource } from "@agentweave/tool-registry";
import { errorMessage } from "../adapters/ai-sdk-mapping.js";
import type {
  AgentExecutionRequest,
  AgentExecutionStream,
  AgentRuntime,
} from "../interfaces/runtime.js";
import { followExecution, waitForExecution } from "./follow.js";

export interface DurableRuntimeOptions {
  /** Must be the store that the worker uses. */
  store: ExecutionStore;
  /** The worker's providers and tools. Here they only serve to reject invalid requests early. */
  providers: ModelProviderRegistry;
  tools?: ToolSource;
  /** Hands an execution to the worker. See `connectWorkflow`. */
  startRun: (executionId: string) => Promise<void>;
  /** Tells a run that waits for a person to look again. See `connectWorkflow`. */
  wakeRun?: (executionId: string) => Promise<void>;
  /** Finds a budget that is used up. The worker checks too, but this way nothing is started. */
  findExhaustedBudget?: (agentId: string) => Promise<BudgetRecord | null>;
}

/**
 * Runs agents in a separate worker, where they survive a crash. This process only starts and
 * follows them, so it may stop at any time without affecting them.
 */
export class DurableRuntime implements AgentRuntime {
  readonly #store: ExecutionStore;
  readonly #providers: ModelProviderRegistry;
  readonly #tools: ToolSource;
  readonly #startRun: (executionId: string) => Promise<void>;
  readonly #wakeRun: (executionId: string) => Promise<void>;
  readonly #findExhaustedBudget: (agentId: string) => Promise<BudgetRecord | null>;

  constructor({
    store,
    providers,
    tools = new ToolRegistry(),
    startRun,
    wakeRun = async () => {},
    findExhaustedBudget = async () => null,
  }: DurableRuntimeOptions) {
    this.#store = store;
    this.#providers = providers;
    this.#tools = tools;
    this.#startRun = startRun;
    this.#wakeRun = wakeRun;
    this.#findExhaustedBudget = findExhaustedBudget;
  }

  /** Returns the full definition of an agent, or rejects if it cannot run here. */
  async check(definition: AgentDefinitionInput): Promise<AgentDefinition> {
    const agent = agentDefinitionSchema.parse(definition);
    // Without resolving the model, because only the worker needs the provider's API key.
    const known = this.#providers.list();
    if (!known.includes(agent.model.provider)) {
      throw new UnknownProviderError(agent.model.provider, known);
    }
    await this.#tools.resolve(agent.tools);
    const exhausted = await this.#findExhaustedBudget(agent.id);
    if (exhausted) throw new BudgetExhaustedError(exhausted);
    return agent;
  }

  /** Starts an execution without waiting for it, and returns its id. */
  async start(request: Omit<AgentExecutionRequest, "abortSignal">): Promise<string> {
    const input = executionInputSchema.parse(request.input);
    const agent = await this.check(request.agent);

    const { id } = await this.#store.createExecution({
      id: randomUUID(),
      agent,
      ...(request.agentVersion !== undefined && { agentVersion: request.agentVersion }),
      input,
      metadata: request.metadata ?? {},
      durable: true,
    });
    await this.launch(id);
    return id;
  }

  /** Hands over a durable execution that is already recorded. `start` does both. */
  async launch(id: string): Promise<void> {
    try {
      await this.#startRun(id);
    } catch (error) {
      // If the run did start after all, it finds that the execution has ended and stops.
      await this.#store.finishExecution(id, {
        type: "agent.failed",
        data: { error: { code: "start_failed", message: errorMessage(error) } },
      });
      throw error;
    }
  }

  async execute(request: AgentExecutionRequest): Promise<ExecutionRecord> {
    const { result } = await this.stream(request);
    return result;
  }

  async stream(request: AgentExecutionRequest): Promise<AgentExecutionStream> {
    const { abortSignal, ...rest } = request;
    const executionId = await this.start(rest);

    let onAbort = () => {};
    const cancelFailed = new Promise<never>((_, reject) => {
      onAbort = () => void this.cancel(executionId, "Cancelled by the caller").catch(reject);
    });
    if (abortSignal?.aborted) onAbort();
    abortSignal?.addEventListener("abort", onAbort, { once: true });

    const result = Promise.race([waitForExecution(this.#store, executionId), cancelFailed]).finally(
      () => abortSignal?.removeEventListener("abort", onAbort),
    );
    // Callers may read only the events.
    result.catch(() => {});
    return { executionId, events: followExecution(this.#store, executionId), result };
  }

  /**
   * Cancels an execution that any process started. Returns once that is recorded. The worker
   * notices within about a second and aborts the model call or the tool's `abortSignal`. A tool that
   * ignores its signal may still take effect, but nothing follows it.
   */
  async cancel(executionId: string, reason = "Cancelled"): Promise<void> {
    await this.#store.finishExecution(executionId, {
      type: "execution.cancelled",
      data: { reason },
    });
    // It has ended either way. This lets its run in the queue end too, if it waits for a person. That
    // is not checked first, because it could begin to wait in between, and then nobody would wake it.
    await this.#wakeRun(executionId).catch(() => {});
  }

  /**
   * Approves or rejects a tool call. The decision is stored first. If waking the run then fails,
   * the worker's reconciler does it within a few minutes.
   */
  async decide(approvalId: string, decision: ApprovalDecision): Promise<ApprovalRecord> {
    const approval = await this.#store.decideApproval(approvalId, decision);
    await this.#wakeRun(approval.executionId).catch(() => {});
    return approval;
  }
}
