import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { ModelProviderRegistry } from "@agentweave/providers";

type StreamResult = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>;
type StreamPart = StreamResult["stream"] extends ReadableStream<infer Part> ? Part : never;
type FinishReason = Extract<StreamPart, { type: "finish" }>["finishReason"]["unified"];

const finish = (reason: FinishReason): StreamPart => ({
  type: "finish",
  finishReason: { unified: reason, raw: reason },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 5, text: 5, reasoning: undefined },
  },
});

/** A model response that streams text in the given chunks. */
export function text(chunks: string[], reason: FinishReason = "stop"): StreamPart[] {
  return [
    { type: "text-start", id: "t" },
    ...chunks.map((delta): StreamPart => ({ type: "text-delta", id: "t", delta })),
    { type: "text-end", id: "t" },
    finish(reason),
  ];
}

/** A model response that calls one tool. */
export function toolCall(toolName: string, input: unknown, toolCallId = "call-1"): StreamPart[] {
  return [
    { type: "tool-call", toolCallId, toolName, input: JSON.stringify(input) },
    finish("tool-calls"),
  ];
}

/** A model that gives the responses in turn, one per step. */
export function mockModel(...responses: StreamPart[][]) {
  return new MockLanguageModelV4({
    doStream: responses.map((parts) => ({ stream: convertArrayToReadableStream(parts) })),
  });
}

export function providersFor(model: MockLanguageModelV4): ModelProviderRegistry {
  return new ModelProviderRegistry().register("mock", { languageModel: () => model });
}
