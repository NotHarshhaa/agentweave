export const sections = [
  { id: "ai-sdk", label: "AI SDK", text: "What AgentWeave is built on" },
  { id: "demo", label: "Demo", text: "Real runs, step by step" },
  { id: "crash", label: "Crash test", text: "Kill a worker and see what happens" },
  { id: "workflows", label: "Workflows", text: "Agents that work together" },
  { id: "capabilities", label: "Capabilities", text: "What is built, and what is planned" },
  { id: "features", label: "Features", text: "What works today" },
  { id: "architecture", label: "Architecture", text: "A map of the platform" },
  { id: "quick-start", label: "Quick start", text: "Run it on your machine" },
];

/**
 * Which section somebody is reading: the last one that starts above the line. None before the
 * first one. At the end of the page it is the last, which may be too short to reach the line.
 */
export function currentSection(
  tops: { id: string; top: number }[],
  line: number,
  atEnd: boolean,
): string | null {
  if (atEnd) return tops.at(-1)?.id ?? null;
  return tops.findLast(({ top }) => top <= line)?.id ?? null;
}
