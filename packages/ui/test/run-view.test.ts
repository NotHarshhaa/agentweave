import type { ExecutionEvent, ExecutionEventDraft } from "@agentweave/agent-core";
import { describe, expect, it } from "vitest";
import { applyEvent, emptyRun } from "../src/run/run-view";

const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 };
const call = { step: 1, toolCallId: "a", toolName: "calculator" };

const started: ExecutionEventDraft[] = [
  { type: "execution.started", data: { model: { provider: "openai", modelId: "any" } } },
  { type: "agent.step.started", data: { step: 1 } },
];

function events(drafts: ExecutionEventDraft[]): ExecutionEvent[] {
  return drafts.map((draft, index) => ({
    ...draft,
    id: `event-${index}`,
    executionId: "run",
    sequence: index + 1,
    timestamp: new Date(index * 1000).toISOString(),
  }));
}
const view = (...drafts: ExecutionEventDraft[]) => events(drafts).reduce(applyEvent, emptyRun);

describe("applyEvent", () => {
  it("shows a call that waits for approval, and what was decided", () => {
    const approvalId = "approval";
    const asked = [
      ...started,
      { type: "tool.approval.requested", data: { ...call, input: {}, approvalId } },
    ] satisfies ExecutionEventDraft[];
    const waiting = view(...asked);
    expect(waiting.status).toBe("waiting");
    expect(waiting.steps[0]?.tools).toMatchObject([
      { status: "waiting", approval: { id: approvalId } },
    ]);
    const done = view(
      ...asked,
      { type: "tool.approval.resolved", data: { ...call, approvalId, approved: true } },
      { type: "tool.call.started", data: { ...call, input: {} } },
      { type: "tool.call.completed", data: { ...call, output: 2 } },
    );
    expect(done.status).toBe("running");
    expect(done.steps[0]?.tools).toMatchObject([
      { status: "completed", approval: { approved: true } },
    ]);
  });

  it("follows a run with a tool call to its end", () => {
    const run = view(
      ...started,
      {
        type: "agent.step.completed",
        data: { step: 1, text: "", finishReason: "tool-calls", usage },
      },
      { type: "tool.call.started", data: { ...call, input: { expression: "1+1" } } },
      { type: "tool.call.completed", data: { ...call, output: 2 } },
      { type: "agent.step.started", data: { step: 2 } },
      { type: "agent.output.delta", data: { step: 2, text: "It is " } },
      { type: "agent.output.delta", data: { step: 2, text: "2" } },
      {
        type: "agent.step.completed",
        data: { step: 2, text: "It is 2", finishReason: "stop", usage },
      },
      { type: "agent.completed", data: { text: "It is 2", finishReason: "stop" } },
    );
    expect(run).toMatchObject({ status: "completed", usage: { totalTokens: 30 } });
    expect(run.steps[0]!.tools).toMatchObject([{ status: "completed", output: 2 }]);
    expect(run.steps[1]!.text).toBe("It is 2");
  });

  it("ignores events that a reconnected stream repeats", () => {
    const [first, second, delta] = events([
      ...started,
      { type: "agent.output.delta", data: { step: 1, text: "Hi" } },
    ]) as [ExecutionEvent, ExecutionEvent, ExecutionEvent];
    const run = [first, second, delta, second, delta].reduce(applyEvent, emptyRun);
    expect(run.steps[0]!.text).toBe("Hi");
  });

  it("drops the text of an interrupted attempt", () => {
    const run = view(
      ...started,
      { type: "agent.output.delta", data: { step: 1, text: "Lost" } },
      { type: "agent.step.started", data: { step: 1, attempt: 2 } },
      { type: "agent.output.delta", data: { step: 1, text: "Kept" } },
    );
    expect(run.steps).toMatchObject([{ attempt: 2, text: "Kept" }]);
  });

  it("marks unfinished tools as interrupted when the run is cancelled", () => {
    const run = view(
      ...started,
      { type: "tool.call.started", data: { ...call, input: {} } },
      { type: "execution.cancelled", data: { reason: "Stopped" } },
    );
    expect(run).toMatchObject({ status: "cancelled", cancelReason: "Stopped" });
    expect(run.steps[0]!.tools[0]!.status).toBe("interrupted");
  });
});
