import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { McpServerRecord } from "@agentweave/agent-core";
import { calculatorTool, ToolRegistry, UnknownToolError } from "@agentweave/tool-registry";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { callMcpTool, McpServerError, readMcpTools, ToolCatalog } from "../src/index.js";

const TOKEN = "secret-token";
const env = { AGENTWEAVE_MCP_TEST: TOKEN };
let url: string;
const seen: (string | undefined)[] = [];

const handler = createMcpHandler(() => {
  const server = new McpServer({ name: "test", version: "1.0.0" });
  const inputSchema = z.object({ city: z.string() });
  const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });
  server.registerTool("weather.now", { description: "Weather", inputSchema }, ({ city }) =>
    text(`Sunny in ${city}`),
  );
  server.registerTool("weather/now", { description: "Twin", inputSchema }, () => text("twin"));
  server.registerTool("broken", { description: "Fails", inputSchema }, () => ({
    ...text("No such city"),
    isError: true,
  }));
  server.registerTool("long", { description: "Long", inputSchema }, () =>
    text("x".repeat(300_000)),
  );
  return server;
});

const http = createServer((request, response) => {
  void (async () => {
    seen.push(request.headers.authorization);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const { method = "GET" } = request;
    const answer = await handler.fetch(
      new Request(`${url}`, {
        method,
        headers: Object.entries(request.headers).map(([k, v]) => [k, String(v)]),
        ...(method === "POST" && { body: Buffer.concat(chunks) }),
      }),
    );
    response.writeHead(answer.status, Object.fromEntries(answer.headers));
    response.end(Buffer.from(await answer.arrayBuffer()));
  })();
});

beforeAll(async () => {
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`;
});
afterAll(() => {
  http.closeAllConnections();
  http.close();
});

const server = (changes = {}) => ({ id: "test", url, tokenVariable: null, ...changes });

describe("MCP servers", () => {
  it("reads tools under names that model providers accept", async () => {
    const tools = await readMcpTools(server());
    expect(tools.map(({ name, remoteName }) => [name, remoteName])).toEqual([
      ["test__weather_now", "weather.now"],
      ["test__weather_now_2", "weather/now"],
      ["test__broken", "broken"],
      ["test__long", "long"],
    ]);
    expect(tools[0]?.inputSchema).toMatchObject({ properties: { city: { type: "string" } } });
  });

  it("calls tools, and turns their errors into errors", async () => {
    const call = (name: string) => callMcpTool(server(), name, { city: "Pune" }, undefined);
    expect(await call("weather.now")).toBe("Sunny in Pune");
    await expect(call("broken")).rejects.toThrow("No such city");
    expect(JSON.stringify(await call("long")).length).toBeLessThan(201_000);
  });

  it("sends the token from the named variable, and only from such variables", async () => {
    seen.length = 0;
    await readMcpTools(server({ tokenVariable: "AGENTWEAVE_MCP_TEST" }), env);
    expect(new Set(seen)).toEqual(new Set([`Bearer ${TOKEN}`]));

    seen.length = 0;
    const others = { DATABASE_URL: "postgres://secret", AGENTWEAVE_MCP_TEST: TOKEN };
    const read = (changes: object) => readMcpTools(server(changes), others);
    await expect(read({ tokenVariable: "DATABASE_URL" })).rejects.toThrow(McpServerError);
    await expect(read({ tokenVariable: "AGENTWEAVE_MCP_NONE" })).rejects.toThrow("Set AGENT");
    await expect(
      read({ url: "http://example.com/mcp", tokenVariable: "AGENTWEAVE_MCP_TEST" }),
    ).rejects.toThrow("https");
    expect(seen).toEqual([]);
  });

  it("explains that a server cannot be reached", async () => {
    await expect(readMcpTools(server({ url: "http://127.0.0.1:1/mcp" }))).rejects.toThrow(
      "Could not connect",
    );
  });
});

describe("ToolCatalog", () => {
  it("offers the stored tools beside those in code, and asks before calling them", async () => {
    const tools = await readMcpTools(server());
    const now = new Date();
    const record: McpServerRecord = {
      ...server(),
      name: "Test",
      tools,
      createdAt: now,
      syncedAt: now,
    };
    const list = vi.fn(async () => [record]);
    const registry = new ToolRegistry().register(calculatorTool);
    const catalog = new ToolCatalog({ registry, servers: { list } });

    const [weather, calculator] = await catalog.resolve(["test__weather_now", "calculator"]);
    expect(calculator).toBe(calculatorTool);
    expect(weather).toMatchObject({ permission: "ask", jsonSchema: tools[0]?.inputSchema });
    const context = {
      executionId: "run",
      toolCallId: "call",
      idempotencyKey: "key",
      abortSignal: undefined,
    };
    expect(await weather!.execute({ city: "Oslo" }, context)).toBe("Sunny in Oslo");
    await expect(catalog.resolve(["test__gone"])).rejects.toThrow(UnknownToolError);
  });
});
