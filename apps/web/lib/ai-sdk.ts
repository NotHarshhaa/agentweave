export interface SdkPart {
  /** The function of the AI SDK, as it is imported. */
  name: string;
  from: string;
  /** What the AI SDK does. */
  sdk: string;
  /** What AgentWeave does with it. */
  ours: string;
  /** Shortened from the source file. */
  code: string;
  /** From the root of the repository. */
  source: string;
}

/** Where AgentWeave uses the AI SDK. A test checks these against the source files. */
export const sdkParts: SdkPart[] = [
  {
    name: "streamText",
    from: "ai",
    sdk: "Asks the model, and streams back its text and the tools it wants.",
    ours: "Saves every step as it arrives, so another worker can continue after a crash.",
    code: "const reply = streamText({\n  model,\n  messages,\n  tools,\n  abortSignal,\n});",
    source: "packages/agent-runtime/src/durable/steps.ts",
  },
  {
    name: "ToolLoopAgent",
    from: "ai",
    sdk: "Lets a model use tools again and again until it has an answer.",
    ours: "Adds step limits, time limits and a stored history. For agents that run inside your own process.",
    code: "const loop = new ToolLoopAgent({\n  model,\n  instructions,\n  tools,\n  stopWhen: isStepCount(maxSteps),\n});",
    source: "packages/agent-runtime/src/adapters/ai-sdk-tool-loop.ts",
  },
  {
    name: "dynamicTool",
    from: "ai",
    sdk: "Describes a tool to any model in the same way.",
    ours: "Checks who may call it, and waits for a person where you want one.",
    code: "dynamicTool({\n  description,\n  inputSchema,\n});",
    source: "packages/agent-runtime/src/durable/steps.ts",
  },
  {
    name: "embedMany",
    from: "ai",
    sdk: "Turns texts into numbers that can be compared by meaning.",
    ours: "Keeps them in PostgreSQL, as memory that your agents can search.",
    code: "const { embeddings } = await embedMany({\n  model,\n  values: texts,\n});",
    source: "packages/providers/src/embed.ts",
  },
  {
    name: "createGateway",
    from: "ai",
    sdk: "Reaches the models of many providers through Vercel AI Gateway.",
    ours: "Offers it next to Gemini, OpenAI, Anthropic and your own server. You choose for each agent.",
    code: "createGateway({ apiKey })\n  .languageModel(modelId);",
    source: "packages/providers/src/defaults.ts",
  },
];
