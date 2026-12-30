import type {
  ExecutionEvent,
  ExecutionStatus,
  JsonValue,
  TokenUsage,
} from "@agentweave/agent-core";

export interface ToolCallView {
  id: string;
  name: string;
  input: JsonValue;
  /** "waiting" means that a person has to approve it. */
  status: "waiting" | "running" | "completed" | "failed" | "interrupted";
  approval?: { id: string; approved?: boolean; decidedBy?: string };
  attempt: number;
  output?: JsonValue;
  error?: string;
  startedAt: string;
  completedAt?: string;
}

export interface StepView {
  step: number;
  attempt: number;
  text: string;
  tools: ToolCallView[];
  usage?: TokenUsage;
  finishReason?: string;
  startedAt: string;
  completedAt?: string;
}

/** What a run looks like after the events seen so far. */
export interface RunView {
  lastSequence: number;
  status: ExecutionStatus;
  steps: StepView[];
  usage: TokenUsage;
  error?: string;
  cancelReason?: string;
  startedAt?: string;
  completedAt?: string;
}

export const emptyRun: RunView = {
  lastSequence: 0,
  status: "queued",
  steps: [],
  usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
};

export function applyEvent(run: RunView, event: ExecutionEvent): RunView {
  // A stream that reconnects can repeat events.
  if (event.sequence <= run.lastSequence) return run;
  const next: RunView = { ...run, lastSequence: event.sequence };
  const at = event.timestamp;

  switch (event.type) {
    case "execution.started":
      return { ...next, status: "running", startedAt: at };
    case "agent.step.started": {
      const { step, attempt = 1 } = event.data;
      // A step that starts again replaces what it had written before.
      const fresh: StepView = { step, attempt, text: "", tools: [], startedAt: at };
      return { ...next, steps: [...run.steps.filter((other) => other.step !== step), fresh] };
    }
    case "agent.output.delta":
      return changeStep(next, event.data.step, (step) => ({
        ...step,
        text: step.text + event.data.text,
      }));
    case "agent.step.completed": {
      const { step: number, text, finishReason, usage } = event.data;
      return {
        ...changeStep(next, number, (step) => ({
          ...step,
          text,
          finishReason,
          usage,
          completedAt: at,
        })),
        usage: {
          inputTokens: run.usage.inputTokens + usage.inputTokens,
          outputTokens: run.usage.outputTokens + usage.outputTokens,
          totalTokens: run.usage.totalTokens + usage.totalTokens,
        },
      };
    }
    case "tool.approval.requested": {
      const { step: number, toolCallId: id, toolName: name, input, approvalId } = event.data;
      const approval = { id: approvalId };
      return {
        ...putTool(next, number, {
          id,
          name,
          input,
          attempt: 1,
          status: "waiting",
          approval,
          startedAt: at,
        }),
        status: "waiting",
      };
    }
    case "tool.approval.resolved": {
      const { approvalId: id, approved, decidedBy } = event.data;
      const approval = { id, approved, ...(decidedBy !== undefined && { decidedBy }) };
      const decided = changeTool(next, event.data, { status: "running", approval });
      const waiting = decided.steps.some(({ tools }) => tools.some((t) => t.status === "waiting"));
      return { ...decided, status: waiting ? "waiting" : "running" };
    }
    case "tool.call.started": {
      const { step: number, toolCallId: id, toolName: name, input, attempt = 1 } = event.data;
      return putTool(next, number, { id, name, input, attempt, status: "running", startedAt: at });
    }
    case "tool.call.completed":
      return changeTool(next, event.data, {
        status: "completed",
        output: event.data.output,
        completedAt: at,
      });
    case "tool.call.failed":
      return changeTool(next, event.data, {
        status: "failed",
        error: event.data.error.message,
        completedAt: at,
      });
    case "agent.completed":
      return end(next, "completed", at);
    case "agent.failed":
      return { ...end(next, "failed", at), error: event.data.error.message };
    case "execution.cancelled":
      return { ...end(next, "cancelled", at), cancelReason: event.data.reason };
    default:
      return next;
  }
}

function changeStep(run: RunView, number: number, change: (step: StepView) => StepView): RunView {
  return { ...run, steps: run.steps.map((step) => (step.step === number ? change(step) : step)) };
}

/** Adds a tool call, or replaces it but keeps what was decided about it. */
function putTool(run: RunView, number: number, tool: ToolCallView): RunView {
  return changeStep(run, number, (step) => {
    const earlier = step.tools.find(({ id }) => id === tool.id);
    if (!earlier) return { ...step, tools: [...step.tools, tool] };
    const merged = { ...tool, ...(earlier.approval && { approval: earlier.approval }) };
    return { ...step, tools: step.tools.map((other) => (other === earlier ? merged : other)) };
  });
}

function changeTool(
  run: RunView,
  call: { step: number; toolCallId: string },
  change: Partial<ToolCallView>,
): RunView {
  return changeStep(run, call.step, (step) => ({
    ...step,
    tools: step.tools.map((tool) => (tool.id === call.toolCallId ? { ...tool, ...change } : tool)),
  }));
}

/** Tools that had not returned when the run ended never will. */
function end(run: RunView, status: ExecutionStatus, at: string): RunView {
  return {
    ...run,
    status,
    completedAt: at,
    steps: run.steps.map((step) => ({
      ...step,
      tools: step.tools.map((tool) =>
        tool.status === "running" || tool.status === "waiting"
          ? { ...tool, status: "interrupted", completedAt: at }
          : tool,
      ),
    })),
  };
}
