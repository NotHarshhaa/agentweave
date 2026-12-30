export interface PatternNode {
  id: string;
  label: string;
  role: string;
  /** The middle of its box, in the units of the drawing. */
  x: number;
  y: number;
  after: string[];
  /** Waits for a person instead of working. */
  person?: boolean;
}
export interface Pattern {
  id: string;
  label: string;
  text: string;
  nodes: PatternNode[];
}
export interface Decision {
  approved: boolean;
  /** Milliseconds since the start. */
  at: number;
}

export const WORK_MS = 1500;
export const TRAVEL_MS = 900;

export const patterns: Pattern[] = [
  {
    id: "sequence",
    label: "One after another",
    text: "Each agent gets the answer of the one before it.",
    nodes: [
      { id: "research", label: "Researcher", role: "Finds facts", x: 120, y: 160, after: [] },
      { id: "write", label: "Writer", role: "Drafts", x: 370, y: 160, after: ["research"] },
      { id: "edit", label: "Editor", role: "Corrects", x: 620, y: 160, after: ["write"] },
      { id: "answer", label: "Answer", role: "Done", x: 870, y: 160, after: ["edit"] },
    ],
  },
  {
    id: "parallel",
    label: "At the same time",
    text: "Steps that do not depend on each other run together. The last one gets all their answers.",
    nodes: [
      { id: "question", label: "Question", role: "Starts all three", x: 120, y: 160, after: [] },
      { id: "prices", label: "Prices", role: "Compares", x: 460, y: 50, after: ["question"] },
      { id: "reviews", label: "Reviews", role: "Reads", x: 460, y: 160, after: ["question"] },
      { id: "specs", label: "Specs", role: "Checks", x: 460, y: 270, after: ["question"] },
      {
        id: "summary",
        label: "Summary",
        role: "Puts it together",
        x: 850,
        y: 160,
        after: ["prices", "reviews", "specs"],
      },
    ],
  },
  {
    id: "approval",
    label: "Ask a person",
    text: "A tool that needs approval waits, for as long as it takes. You decide what happens next.",
    nodes: [
      {
        id: "support",
        label: "Support agent",
        role: "Reads the request",
        x: 120,
        y: 160,
        after: [],
      },
      {
        id: "refund",
        label: "send_refund",
        role: "Needs approval",
        x: 490,
        y: 160,
        after: ["support"],
        person: true,
      },
      { id: "reply", label: "Reply", role: "Continues", x: 860, y: 160, after: ["refund"] },
    ],
  },
];

/** When each step starts and ends. Infinity for what still waits for a person. */
export function schedule({ nodes }: Pattern, decision: Decision | null) {
  const times = new Map<string, { start: number; end: number }>();
  // Every step is listed after those it depends on.
  for (const { id, after, person } of nodes) {
    const ready = Math.max(0, ...after.map((other) => times.get(other)!.end + TRAVEL_MS));
    const end = person ? (decision?.at ?? Infinity) : ready + WORK_MS;
    times.set(id, { start: ready, end });
  }
  return times;
}

export type NodeStatus = "idle" | "active" | "done";

export const statusAt = (
  { start, end }: { start: number; end: number },
  now: number,
): NodeStatus => (now < start ? "idle" : now < end ? "active" : "done");
