import { createHash } from "node:crypto";
import { isTerminalStatus } from "@agentweave/agent-core";
import type { ExecutionEvent, ExecutionRecord } from "@agentweave/agent-core";

export type SpanAttributes = Record<string, string | number | boolean | string[]>;

/** One piece of work in a run, such as a model call. */
export interface TraceSpan {
  /** 16 hexadecimal digits, as OpenTelemetry requires. Always the same for the same work. */
  id: string;
  /** Null for the run itself. */
  parentId: string | null;
  name: string;
  kind: "run" | "model" | "tool" | "approval";
  startedAt: string;
  /** Null while it goes on. */
  endedAt: string | null;
  /** Set if it failed. */
  error: string | null;
  /** Named after OpenTelemetry's conventions for generative AI where those have a name. */
  attributes: SpanAttributes;
}

export interface Trace {
  /** 32 hexadecimal digits: the id of the run without its dashes. */
  id: string;
  /** The run first, then its work in the order in which it began. */
  spans: TraceSpan[];
}

type RunFields = Pick<
  ExecutionRecord,
  | "agent"
  | "agentId"
  | "agentVersion"
  | "completedAt"
  | "cost"
  | "createdAt"
  | "error"
  | "id"
  | "metadata"
  | "projectId"
  | "status"
  | "usage"
>;

/** What the run was started by, such as "workflowRunId". Other metadata belongs to the user. */
const ORIGINS = ["source", "conversationId", "workflowRunId", "evaluationRunId"] as const;

/**
 * Works out the trace of a run from its history. Unlike spans that a process keeps until they end,
 * this survives crashes, and shows interrupted work too. What was said is left out.
 */
export function buildTrace(run: RunFields, events: readonly ExecutionEvent[]): Trace {
  const { agent, id: runId } = run;
  const rootId = spanId(runId, "run");
  const model: SpanAttributes = {
    "gen_ai.provider.name": agent.model.provider,
    "gen_ai.request.model": agent.model.modelId,
  };
  const root: TraceSpan = {
    id: rootId,
    parentId: null,
    name: `invoke_agent ${agent.name}`,
    kind: "run",
    startedAt: run.createdAt.toISOString(),
    endedAt: run.completedAt?.toISOString() ?? null,
    error: run.error?.message ?? null,
    attributes: {
      "gen_ai.operation.name": "invoke_agent",
      "gen_ai.agent.id": run.agentId,
      "gen_ai.agent.name": agent.name,
      "gen_ai.agent.version": String(run.agentVersion),
      ...model,
      "gen_ai.usage.input_tokens": run.usage.inputTokens,
      "gen_ai.usage.output_tokens": run.usage.outputTokens,
      "agentweave.run.id": runId,
      "agentweave.run.status": run.status,
      "agentweave.project.id": run.projectId,
      ...(run.cost !== null && { "agentweave.cost.usd": run.cost }),
      ...(run.error && { "error.type": run.error.code }),
      ...originOf(run),
    },
  };
  const spans = [root];
  /** What has begun but not ended, by a name for the work. */
  const open = new Map<string, TraceSpan>();

  const begin = (
    key: string,
    at: string,
    span: Pick<TraceSpan, "attributes" | "kind" | "name">,
  ) => {
    // The same work begins again only if the process that did it is gone.
    end(key, at, { error: "Interrupted", type: "interrupted" });
    const begun: TraceSpan = {
      id: spanId(runId, `${key}:${spans.length}`),
      parentId: rootId,
      startedAt: at,
      endedAt: null,
      error: null,
      ...span,
    };
    spans.push(begun);
    open.set(key, begun);
  };
  const end = (
    key: string,
    at: string,
    outcome: { attributes?: SpanAttributes; error?: string; type?: string } = {},
  ) => {
    const span = open.get(key);
    if (!span) return;
    open.delete(key);
    span.endedAt = at;
    span.error = outcome.error ?? null;
    Object.assign(span.attributes, outcome.attributes);
    if (outcome.type) span.attributes["error.type"] = outcome.type;
  };

  for (const event of events) {
    const at = event.timestamp;
    switch (event.type) {
      case "agent.step.started": {
        const { step, attempt = 1 } = event.data;
        begin("model", at, {
          name: `chat ${agent.model.modelId}`,
          kind: "model",
          attributes: {
            "gen_ai.operation.name": "chat",
            ...model,
            "agentweave.step": step,
            "agentweave.attempt": attempt,
          },
        });
        break;
      }
      case "agent.step.completed":
        end("model", at, {
          attributes: {
            "gen_ai.usage.input_tokens": event.data.usage.inputTokens,
            "gen_ai.usage.output_tokens": event.data.usage.outputTokens,
            "gen_ai.response.finish_reasons": [event.data.finishReason],
          },
        });
        break;
      case "tool.approval.requested": {
        const { step, toolCallId, toolName } = event.data;
        begin(callKey("approval", event.data), at, {
          name: `wait_for_approval ${toolName}`,
          kind: "approval",
          attributes: {
            "gen_ai.tool.name": toolName,
            "gen_ai.tool.call.id": toolCallId,
            "agentweave.step": step,
          },
        });
        break;
      }
      case "tool.approval.resolved":
        end(callKey("approval", event.data), at, {
          attributes: { "agentweave.approved": event.data.approved },
        });
        break;
      case "tool.call.started": {
        const { step, toolCallId, toolName, attempt = 1 } = event.data;
        begin(callKey("tool", event.data), at, {
          name: `execute_tool ${toolName}`,
          kind: "tool",
          attributes: {
            "gen_ai.operation.name": "execute_tool",
            "gen_ai.tool.name": toolName,
            "gen_ai.tool.call.id": toolCallId,
            "agentweave.step": step,
            "agentweave.attempt": attempt,
          },
        });
        break;
      }
      case "tool.call.completed":
        end(callKey("tool", event.data), at);
        break;
      case "tool.call.failed": {
        const { code, message } = event.data.error;
        end(callKey("tool", event.data), at, { error: message, type: code });
        break;
      }
      case "agent.failed":
        // Whatever was going on is what failed.
        for (const key of [...open.keys()]) {
          end(key, at, { error: event.data.error.message, type: event.data.error.code });
        }
        break;
      default:
    }
  }
  if (isTerminalStatus(run.status)) {
    for (const key of [...open.keys()]) {
      end(key, root.endedAt ?? root.startedAt, { error: "Cancelled", type: "cancelled" });
    }
  }
  return { id: runId.replaceAll("-", ""), spans };
}

const callKey = (kind: string, call: { step: number; toolCallId: string }) =>
  JSON.stringify([kind, call.step, call.toolCallId]);

const spanId = (runId: string, name: string) =>
  createHash("sha256").update(`${runId}:${name}`).digest("hex").slice(0, 16);

function originOf({ metadata }: RunFields): SpanAttributes {
  const attributes: SpanAttributes = {};
  for (const name of ORIGINS) {
    const value = metadata[name];
    if (typeof value === "string") attributes[`agentweave.${toSnakeCase(name)}`] = value;
  }
  return attributes;
}

const toSnakeCase = (name: string) =>
  name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
