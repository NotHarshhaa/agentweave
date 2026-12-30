import { z } from "zod";
import type { JsonValue } from "./json.js";

/** Environment variables with this prefix can hold an MCP server's token. No others are sent. */
export const MCP_TOKEN_PREFIX = "AGENTWEAVE_MCP_";

export const mcpServerInputSchema = z.strictObject({
  /** Starts the names of the server's tools, as in "github__create_issue". */
  id: z
    .string()
    .max(30)
    .regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, 'Server ids are lowercase slugs, such as "github"'),
  name: z.string().trim().min(1).max(200),
  /** Address of the server's Streamable HTTP endpoint. */
  url: z.url({ protocol: /^https?$/ }).max(2000),
  /** Name of the environment variable with the token to send. The token itself is not stored. */
  tokenVariable: z
    .string()
    .regex(
      /^AGENTWEAVE_MCP_[A-Z0-9_]+$/,
      `The variable's name must start with ${MCP_TOKEN_PREFIX}, then use capitals, digits and _`,
    )
    .nullable()
    .default(null),
});

/** A tool as the server described it when its tools were last read. */
export interface McpToolRecord {
  /** The name that agents use. */
  name: string;
  /** The name that the server uses. */
  remoteName: string;
  description: string;
  inputSchema: Record<string, JsonValue>;
}

export type McpServerInput = z.output<typeof mcpServerInputSchema>;

export interface McpServerRecord extends McpServerInput {
  tools: McpToolRecord[];
  createdAt: Date;
  /** When the tools were read. */
  syncedAt: Date;
}
