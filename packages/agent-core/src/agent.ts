import { z } from "zod";

export const modelReferenceSchema = z.strictObject({
  /** Id the provider is registered under, such as "google". */
  provider: z.string().min(1),
  /** Model id as the provider defines it. */
  modelId: z.string().min(1),
  settings: z
    .strictObject({
      temperature: z.number().min(0).optional(),
      maxOutputTokens: z.int().positive().optional(),
    })
    .optional(),
});

export const executionLimitsSchema = z.strictObject({
  /** Maximum number of model calls in one execution. */
  maxSteps: z.int().min(1).max(100).default(10),
  /** Time limit for the whole execution, including tool calls. */
  timeoutMs: z.int().min(1).max(3_600_000).default(60_000),
});

/** Accepted by every supported model provider. */
export const toolNameSchema = z
  .string()
  .regex(
    /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/,
    "Tool names start with a letter or underscore, then use letters, digits, _ or -, up to 64 characters",
  );

/** "ask" pauses the run until a person approves the call. "deny" hides the tool from the agent. */
export const toolPermissionSchema = z.enum(["allow", "ask", "deny"]);

export const agentDefinitionSchema = z.strictObject({
  /** Stable identifier. Changing anything else about the agent creates a new version of it. */
  id: z
    .string()
    .max(100)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Agent ids are lowercase slugs, such as "research-agent"'),
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  model: modelReferenceSchema,
  instructions: z.string().min(1),
  /** Names of the tools the agent may call. It cannot see or call any other registered tool. */
  tools: z
    .array(toolNameSchema)
    .refine((names) => new Set(names).size === names.length, "Tool names must be unique")
    .default([]),
  /** Overrides what the agent's tools ask for themselves. The other tools keep their own setting. */
  permissions: z.record(toolNameSchema, toolPermissionSchema).optional(),
  execution: executionLimitsSchema.prefault({}),
});

export type ModelReference = z.output<typeof modelReferenceSchema>;
export type ToolPermission = z.output<typeof toolPermissionSchema>;
export type ExecutionLimits = z.output<typeof executionLimitsSchema>;
export type AgentDefinition = z.output<typeof agentDefinitionSchema>;
/** An agent definition as written by a developer, before defaults are applied. */
export type AgentDefinitionInput = z.input<typeof agentDefinitionSchema>;

/** Validates an agent definition and applies its defaults. */
export function defineAgent(definition: AgentDefinitionInput): AgentDefinition {
  return agentDefinitionSchema.parse(definition);
}
