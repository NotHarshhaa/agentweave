import type { AgentDefinition } from "@agentweave/agent-core";
import { createDefaultProviderRegistry } from "@agentweave/providers";
import { WorkflowAgent } from "@ai-sdk/workflow";
import type { ModelCallStreamPart } from "@ai-sdk/workflow";
import { isStepCount, jsonSchema, tool } from "ai";
import type { JSONSchema7 } from "ai";
import { getWorkflowMetadata, getWritable } from "workflow";
import { z } from "zod";
import { tools as registry } from "../tools";

/**
 * Runs any agent definition. Agents are data here, so new ones need no new workflow and no rebuild:
 * models and tools are looked up by name inside durable steps.
 */
export async function runAgent(definition: AgentDefinition, prompt: string) {
  "use workflow";

  const { workflowRunId } = getWorkflowMetadata();
  const descriptions = await describeTools(definition.tools);

  // An arrow function on purpose: the SDK's build drops a nested function declaration.
  const createModel = async () => {
    "use step";
    return createDefaultProviderRegistry().resolve(definition.model);
  };

  const agent = new WorkflowAgent({
    model: createModel,
    instructions: definition.instructions,
    tools: Object.fromEntries(
      descriptions.map(({ name, description, schema }) => [
        name,
        tool({
          description,
          inputSchema: jsonSchema<unknown>(schema),
          execute: (input, { toolCallId }) => callTool(name, input, workflowRunId, toolCallId),
        }),
      ]),
    ),
    includeMessagesInToolExecution: false,
    stopWhen: isStepCount(definition.execution.maxSteps),
  });

  const result = await agent.stream({ prompt, writable: getWritable<ModelCallStreamPart>() });
  return { text: result.steps.at(-1)?.text ?? "", steps: result.steps.length };
}

async function describeTools(names: string[]) {
  "use step";
  return registry.resolve(names).map(({ name, description, inputSchema }) => ({
    name,
    description,
    schema: z.toJSONSchema(inputSchema) as JSONSchema7,
  }));
}

async function callTool(name: string, input: unknown, executionId: string, toolCallId: string) {
  "use step";
  const [found] = registry.resolve([name]);
  const parsed = found!.inputSchema.parse(input);
  return found!.execute(parsed, { executionId, toolCallId, abortSignal: undefined });
}
