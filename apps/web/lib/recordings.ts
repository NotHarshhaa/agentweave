import calculation from "@/recordings/calculation.json";
import recovery from "@/recordings/recovery.json";
import revenue from "@/recordings/revenue.json";
import type { Recording } from "./playback";

export const recordings: { id: string; label: string; summary: string; recording: Recording }[] = [
  {
    id: "calculation",
    label: "Use a tool",
    summary: "The agent calls a calculator instead of guessing the answer.",
    recording: calculation as Recording,
  },
  {
    id: "revenue",
    label: "Several steps",
    summary: "Five calculations, then a table with the results.",
    recording: revenue as Recording,
  },
  {
    id: "recovery",
    label: "Survive a crash",
    summary:
      "We killed the worker while it was writing. Another one took over, without repeating the calculation.",
    recording: recovery as Recording,
  },
];
