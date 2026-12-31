import { AgentWeaveError, MCP_TOKEN_PREFIX, toJsonValue } from "@agentweave/agent-core";
import type { JsonValue, McpServerInput, McpToolRecord } from "@agentweave/agent-core";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const CONNECT_MS = 15_000;
/** A call may take as long as the run allows. The run's own limit ends it through the signal. */
const CALL_MS = 3_600_000;
const MAX_TOOLS = 500;
const MAX_RESULT_CHARS = 200_000;
const MAX_NAME = 64;

export class McpServerError extends AgentWeaveError {
  constructor(message: string, options?: ErrorOptions) {
    super("mcp_server_error", message, options);
  }
}

type Connection = Pick<McpServerInput, "id" | "url" | "tokenVariable">;
type Env = Record<string, string | undefined>;

/** Reads which tools a server offers. */
export async function readMcpTools(
  server: Connection,
  env: Env = process.env,
): Promise<McpToolRecord[]> {
  const signal = AbortSignal.timeout(CONNECT_MS * 2);
  const { tools } = await withClient(server, env, signal, (client) =>
    client.listTools(undefined, { signal }),
  );
  if (tools.length > MAX_TOOLS) {
    throw new McpServerError(`The server offers more than ${MAX_TOOLS} tools.`);
  }
  const taken = new Set<string>();
  return tools.map(({ name: remoteName, title, description, inputSchema }) => ({
    name: localName(server.id, remoteName, taken),
    remoteName,
    description: description || title || remoteName,
    inputSchema: toJsonValue(inputSchema) as Record<string, JsonValue>,
  }));
}

/** Calls a tool. Throws if the tool reports an error, as tools written in code do. */
export async function callMcpTool(
  server: Connection,
  remoteName: string,
  input: Record<string, unknown>,
  signal: AbortSignal | undefined,
  env: Env = process.env,
): Promise<JsonValue> {
  const result = await withClient(server, env, signal, (client) =>
    client.callTool(
      { name: remoteName, arguments: input },
      { timeout: CALL_MS, ...(signal && { signal }) },
    ),
  );
  const text = result.content.map((part) =>
    part.type === "text" ? part.text : `[${part.type} left out]`,
  );
  if (result.isError) throw new Error(shorten(text.join("\n")) || "The tool failed.");
  const output = result.structuredContent ?? text.join("\n");
  const json = toJsonValue(output);
  return JSON.stringify(json).length > MAX_RESULT_CHARS ? shorten(JSON.stringify(json)) : json;
}

/** Connects for one request, so that nothing has to be kept alive or repaired in between. */
async function withClient<T>(
  { url, tokenVariable }: Connection,
  env: Env,
  signal: AbortSignal | undefined,
  work: (client: Client) => Promise<T>,
): Promise<T> {
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    ...(tokenVariable && { authProvider: { token: token(url, tokenVariable, env) } }),
  });
  const client = new Client(
    { name: "agentweave", version: "0.2.0" },
    { versionNegotiation: { mode: "auto" } },
  );
  try {
    try {
      await client.connect(transport, { timeout: CONNECT_MS, ...(signal && { signal }) });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new McpServerError(`Could not connect to the MCP server: ${reason}`, { cause: error });
    }
    return await work(client);
  } finally {
    await client.close().catch(() => {});
  }
}

function token(url: string, variable: string, env: Env): () => Promise<string> {
  // The API checks this as well. Here it also covers records that came into the database otherwise.
  if (!variable.startsWith(MCP_TOKEN_PREFIX)) {
    throw new McpServerError(`${variable} does not start with ${MCP_TOKEN_PREFIX}.`);
  }
  const value = env[variable];
  if (!value) throw new McpServerError(`Set ${variable} in .env, then restart.`);
  const { protocol, hostname } = new URL(url);
  const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  if (protocol !== "https:" && !isLocal) {
    throw new McpServerError("A token can only be sent to an https address.");
  }
  return async () => value;
}

/** Fits a server's tool name to what model providers accept, and keeps it unique. */
function localName(serverId: string, remoteName: string, taken: Set<string>): string {
  const base = `${serverId}__${remoteName.replaceAll(/[^a-zA-Z0-9_-]/g, "_")}`;
  let name = base.slice(0, MAX_NAME);
  for (let number = 2; taken.has(name); number++) {
    const suffix = `_${number}`;
    name = base.slice(0, MAX_NAME - suffix.length) + suffix;
  }
  taken.add(name);
  return name;
}

function shorten(text: string): string {
  if (text.length <= MAX_RESULT_CHARS) return text;
  return `${text.slice(0, MAX_RESULT_CHARS)}\n[The rest was left out, because it is too long.]`;
}
