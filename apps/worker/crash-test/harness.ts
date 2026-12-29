import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface Harness {
  url: string;
  /** Number of requests the model received. */
  modelCalls: number;
  /** Items in the order that the record tool's side effect happened. */
  effects: string[];
  /** The idempotency key sent with each effect. */
  keys: string[];
  /** When the caller gave up on the request that is never answered. */
  droppedAt: number;
  close(): void;
}

export type Moment = "model:3" | "before:two" | "effect:two";

const items = ["one", "two", "three"];
export const expectedText = "Recorded one, two and three.";

/**
 * Plays the parts of the model provider and of the service behind the record tools. It outlives the
 * process under test, so it sees everything that process does, repeats included. Like a real model,
 * it gives its tool calls new ids every time, even when asked the same thing again.
 *
 * The first time `moment` is reached, `onMoment` is called with the caller's process id. That
 * request is never answered, so the process is killed while it waits. With `freezeMs` the tool is
 * told to freeze its process for that long instead.
 */
export async function startHarness(
  moment: Moment | undefined,
  onMoment: (pid: number) => void,
  freezeMs = 0,
): Promise<Harness> {
  let reached = false;
  const isMoment = (candidate: string, response: ServerResponse) => {
    if (reached || candidate !== moment) return false;
    reached = true;
    response.once("close", () => (harness.droppedAt = Date.now()));
    return true;
  };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    let text = "";
    for await (const chunk of request) text += String(chunk);
    const body = JSON.parse(text) as never;

    if (request.url === "/tool") {
      const { phase, item, key, pid } = body as Record<string, string>;
      if (phase === "effect") {
        harness.effects.push(item!);
        harness.keys.push(key!);
      }
      const now = isMoment(`${phase}:${item}`, response);
      if (now) onMoment(Number(pid));
      if (now && !freezeMs) return;
      response.end(JSON.stringify({ freezeMs: now ? freezeMs : 0 }));
      return;
    }

    harness.modelCalls++;
    const { messages, tools } = body as {
      messages: { role: string }[];
      tools: { function: { name: string } }[];
    };
    const done = messages.filter(({ role }) => role === "tool").length;
    response.writeHead(200, { "content-type": "text/event-stream" });
    const send = (delta: object, finish_reason: string | null = null) =>
      response.write(
        `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", created: 1, model: "fake", choices: [{ index: 0, delta, finish_reason }] })}\n\n`,
      );

    // Part of the answer is out when the process dies.
    send({ role: "assistant", content: "" });
    if (isMoment(`model:${done + 1}`, response)) return onMoment(0);
    const item = items[done];
    if (item) {
      const call = { name: tools[0]!.function.name, arguments: JSON.stringify({ item }) };
      send({
        tool_calls: [{ index: 0, id: `call_${randomUUID()}`, type: "function", function: call }],
      });
      send({}, "tool_calls");
    } else {
      send({ content: expectedText });
      send({}, "stop");
    }
    response.end("data: [DONE]\n\n");
  };

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      // Requests cut off by the kill end up here too.
      response.destroy(error instanceof Error ? error : undefined);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  const harness: Harness = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    modelCalls: 0,
    effects: [],
    keys: [],
    droppedAt: 0,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
  return harness;
}
