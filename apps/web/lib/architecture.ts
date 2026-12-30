export interface Part {
  id: string;
  label: string;
  text: string;
  planned?: boolean;
}

/** The same parts and connections as in the diagram of the README. */
export const people: Part = {
  id: "users",
  label: "Developers and users",
  text: "Build agents, start them, and decide what they may do.",
};
export const control: Part[] = [
  {
    id: "dashboard",
    label: "Next.js dashboard",
    text: "Build agents, follow runs live, approve tool calls and see what it all costs.",
  },
  {
    id: "agents",
    label: "Agent management",
    text: "Drafts, published versions and a playground to try them in.",
  },
  {
    id: "workflows",
    label: "Workflow management",
    text: "Which agent goes first, and who gets its answer.",
  },
  {
    id: "registry",
    label: "Tool and MCP registry",
    text: "The tools and MCP servers that agents can be given.",
  },
  {
    id: "governance",
    label: "Security and governance",
    text: "Organizations, projects, roles, budgets and an audit log.",
  },
];
export const api: Part = {
  id: "api",
  label: "Platform API",
  text: "The one way in, for the dashboard and for your own applications. Starts agents and streams what they do.",
};
export const execution: Part[] = [
  {
    id: "runtime",
    label: "Agent runtime",
    text: "Asks the model, runs the tools it wants, and repeats until there is an answer.",
  },
  {
    id: "orchestration",
    label: "Agent orchestration",
    text: "Passes answers from one agent to the next, and runs independent steps together.",
  },
  {
    id: "workers",
    label: "Agent workers",
    text: "Do the work in the background. If one dies, another continues from the last saved step.",
  },
  {
    id: "tools",
    label: "Tool executor",
    text: "Checks the input and the permission, then runs your TypeScript.",
  },
  {
    id: "mcp",
    label: "MCP gateway",
    text: "Calls the tools of MCP servers.",
  },
];
export const data: Part[] = [
  {
    id: "telemetry",
    label: "OpenTelemetry",
    text: "Traces of every run, sent to a collector of your choice.",
  },
  {
    id: "postgres",
    label: "PostgreSQL + pgvector",
    text: "Every run, step and event, and the memories that agents search by meaning.",
  },
  { id: "storage", label: "Object storage", text: "For files. Still to come.", planned: true },
];
export const models: Part = {
  id: "models",
  label: "LLM providers",
  text: "Gemini, OpenAI, Anthropic, Vercel AI Gateway, or any OpenAI-compatible server.",
};

export const parts: Part[] = [people, ...control, api, ...execution, ...data, models];
export const partById = new Map(parts.map((part) => [part.id, part]));

/** Who calls or writes to whom. */
export const links: [from: string, to: string][] = [
  ["users", "dashboard"],
  ["dashboard", "api"],
  ["api", "agents"],
  ["api", "workflows"],
  ["api", "registry"],
  ["api", "governance"],
  ["api", "runtime"],
  ["runtime", "orchestration"],
  ["orchestration", "workers"],
  ["workers", "tools"],
  ["tools", "mcp"],
  ["runtime", "models"],
  ["mcp", "models"],
  ["api", "postgres"],
  ["runtime", "postgres"],
  ["workers", "postgres"],
  ["runtime", "telemetry"],
  ["api", "storage"],
];

/** The way of a request through the platform. */
export const tour = [
  "users",
  "dashboard",
  "api",
  "runtime",
  "orchestration",
  "workers",
  "tools",
  "mcp",
  "models",
];

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The ends of a line between two boxes: straight where they face each other, else slanted. */
export function lineBetween(a: Box, b: Box) {
  const middle = (from: number, size: number, other: number, otherSize: number) => {
    const start = Math.max(from, other);
    const end = Math.min(from + size, other + otherSize);
    return end > start ? (start + end) / 2 : null;
  };
  const x = middle(a.x, a.width, b.x, b.width);
  const y = middle(a.y, a.height, b.y, b.height);
  return {
    x1: x ?? a.x + a.width / 2,
    y1: y ?? a.y + a.height / 2,
    x2: x ?? b.x + b.width / 2,
    y2: y ?? b.y + b.height / 2,
  };
}
