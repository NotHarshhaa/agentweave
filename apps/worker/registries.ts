import { createDefaultProviderRegistry } from "@agentweave/providers";
import { calculatorTool, ToolRegistry } from "@agentweave/tool-registry";

/**
 * The model providers and tools that durable agents can use. Add your own here, and rebuild the
 * worker. Applications give the same ones to `DurableRuntime`.
 */
export const providers = createDefaultProviderRegistry();
export const tools = new ToolRegistry().register(calculatorTool);
