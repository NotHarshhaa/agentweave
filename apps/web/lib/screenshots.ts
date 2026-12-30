export const SCREENSHOT_WIDTH = 2160;
export const SCREENSHOT_HEIGHT = 1350;

export interface Screenshot {
  /** The name in `apps/dashboard/scripts/screenshots.mjs`, which takes them. */
  id: string;
  label: string;
  text: string;
}

export const screenshotGroups: { label: string; screens: Screenshot[] }[] = [
  {
    label: "Run",
    screens: [
      {
        id: "home",
        label: "New run",
        text: "Pick an agent, give it a task, and see what ran last.",
      },
      {
        id: "run",
        label: "Run",
        text: "Follow every step, and open a tool call to see what went in and out.",
      },
      {
        id: "approval",
        label: "Approval",
        text: "The agent waits until a person approves the refund, or says why not.",
      },
      {
        id: "approvals",
        label: "All approvals",
        text: "Everything that waits for a decision, in one place.",
      },
      {
        id: "conversation",
        label: "Conversation",
        text: "Talk to an agent that remembers what was said before.",
      },
    ],
  },
  {
    label: "Build",
    screens: [
      {
        id: "agents",
        label: "Agents",
        text: "All agents of a project, with their models and tools.",
      },
      {
        id: "builder",
        label: "Agent builder",
        text: "Edit a draft and try it in the playground, then publish it as a new version.",
      },
      {
        id: "workflow-editor",
        label: "Workflow editor",
        text: "Choose who does what, and pass answers from one step to the next.",
      },
      {
        id: "workflow",
        label: "Workflow run",
        text: "Two agents collect the facts, one writes the report, and one checks it.",
      },
      {
        id: "memory",
        label: "Memory",
        text: "Texts that agents find by their meaning, and can add to if you approve.",
      },
      {
        id: "mcp",
        label: "MCP servers",
        text: "Connect a server by its address, and give its tools to your agents.",
      },
    ],
  },
  {
    label: "Check",
    screens: [
      { id: "runs", label: "Runs", text: "Every run, with its status, duration, tokens and cost." },
      {
        id: "trace",
        label: "Trace",
        text: "Where the time went: model calls, tool calls, and waiting for a person.",
      },
      {
        id: "dataset",
        label: "Dataset",
        text: "Questions for an agent, and what must be true of its answers.",
      },
      {
        id: "evaluation",
        label: "Test results",
        text: "See what got better or worse since the last test.",
      },
      { id: "usage", label: "Usage", text: "What agents and models cost, day by day." },
    ],
  },
  {
    label: "Manage",
    screens: [
      {
        id: "budgets",
        label: "Budgets",
        text: "Limit what an organization, a project or an agent may spend.",
      },
      {
        id: "prices",
        label: "Model prices",
        text: "Enter what your models cost, and every run has a price.",
      },
      {
        id: "organization",
        label: "Organization",
        text: "Give each team its own project, and choose who may manage it.",
      },
      { id: "users", label: "Users", text: "Invite people, and choose what they may do." },
      { id: "api-keys", label: "API keys", text: "Let your own applications start agents." },
      { id: "audit", label: "Audit log", text: "Who changed what, and when." },
    ],
  },
];

export const screenshots = screenshotGroups.flatMap(({ screens }) => screens);

export const screenshotPath = (id: string, theme: "light" | "dark") =>
  `/screenshots/${id}-${theme}.webp`;
