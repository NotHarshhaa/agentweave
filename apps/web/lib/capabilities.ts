import {
  agent,
  checklist,
  gate,
  loop,
  memory,
  network,
  pulse,
  servers,
  shield,
  tools,
} from "./dot-shapes";
import type { Shape } from "./dot-shapes";

export interface Capability {
  id: string;
  label: string;
  text: string;
  /** What can be used now. */
  built: string[];
  planned: string[];
  shape: Shape;
}

/** The core capabilities of the README. Move an item from `planned` to `built` once it works. */
export const capabilities: Capability[] = [
  {
    id: "agent-engineering",
    label: "Agent engineering",
    text: "One place to create and manage your agents.",
    built: [
      "Agent builder",
      "Instructions and settings",
      "Choice of model and provider",
      "Tool selection",
      "Step and time limits",
      "Drafts and published versions",
      "Reuse in many workflows",
      "Playground",
    ],
    planned: [],
    shape: agent,
  },
  {
    id: "orchestration",
    label: "Multi-agent orchestration",
    text: "Workflows in which several agents share the work.",
    built: [
      "One agent after another",
      "Agents at the same time",
      "Answers passed between steps",
      "People in the loop",
    ],
    planned: [
      "Supervisor and workers",
      "Hierarchies of agents",
      "Agent handoffs",
      "Conditional steps",
    ],
    shape: network,
  },
  {
    id: "tools",
    label: "Tools and MCP",
    text: "Connect agents to your systems, and decide what they may touch.",
    built: [
      "Custom TypeScript tools",
      "MCP servers",
      "Tool registry",
      "Checked inputs",
      "Permission for each tool",
      "History of every call",
    ],
    planned: [],
    shape: tools,
  },
  {
    id: "memory",
    label: "Memory and context",
    text: "What agents remember, and how they find it again.",
    built: [
      "Conversation history",
      "Long-term memories",
      "Search by meaning",
      "Vectors in PostgreSQL",
      "Conversation management",
      "Adding and deleting memories",
    ],
    planned: ["Context summaries"],
    shape: memory,
  },
  {
    id: "runtime",
    label: "Agent runtime",
    text: "Runs agents on top of the Vercel AI SDK, and keeps going after a crash.",
    built: [
      "Tool loop",
      "Streamed answers",
      "Durable background runs",
      "Crash recovery",
      "Live progress",
      "Cancelling from anywhere",
      "Retries and clear errors",
      "Budgets and timeouts",
    ],
    planned: [],
    shape: loop,
  },
  {
    id: "human",
    label: "Human in the loop",
    text: "Choose the tools that must wait until a person says yes.",
    built: [
      "Approval requests",
      "Runs that pause and go on",
      "Approve or reject",
      "Rules for sensitive tools",
      "Stopping a run by hand",
      "Record of who decided",
    ],
    planned: [],
    shape: gate,
  },
  {
    id: "evaluation",
    label: "Agent evaluation",
    text: "Know whether a change made your agent better or worse.",
    built: [
      "Datasets and test cases",
      "Checks of the answer",
      "Checks of tool calls",
      "Judged by another model",
      "Regression tests in CI",
      "Comparison with earlier tests",
    ],
    planned: ["Evaluation of the whole path"],
    shape: checklist,
  },
  {
    id: "observability",
    label: "Agent observability",
    text: "See what an agent did, how long it took and what it cost.",
    built: [
      "Traces of every run",
      "Step timeline",
      "Tool calls",
      "Duration of each step",
      "Token use",
      "Cost tracking",
      "Errors of failed runs",
      "OpenTelemetry export",
    ],
    planned: [],
    shape: pulse,
  },
  {
    id: "governance",
    label: "Security and governance",
    text: "Control who can do what, and how much it may cost.",
    built: [
      "Admins and members",
      "Organizations and projects",
      "API keys",
      "Rules for tools",
      "Audit log",
      "Separate data for each project",
      "Budgets per day or month",
    ],
    planned: ["Secrets management"],
    shape: shield,
  },
  {
    id: "operations",
    label: "Deployment and operations",
    text: "Bring agents to production, and keep them running there.",
    built: ["Agent versions", "Return to an earlier version", "Several workers at once"],
    planned: ["Environments", "Docker", "Kubernetes", "Vercel deployment"],
    shape: servers,
  },
];
