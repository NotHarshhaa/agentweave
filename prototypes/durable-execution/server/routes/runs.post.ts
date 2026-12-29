import { defineAgent } from "@agentweave/agent-core";
import type { AgentDefinitionInput } from "@agentweave/agent-core";
import { defineEventHandler } from "nitro/h3";
import { start } from "workflow/api";
import { runAgent } from "../../workflows/run-agent";

export default defineEventHandler(async ({ req }) => {
  const { agent, prompt } = (await req.json()) as { agent: AgentDefinitionInput; prompt: string };
  const run = await start(runAgent, [defineAgent(agent), prompt]);
  return { runId: run.runId };
});
