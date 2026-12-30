import { z } from "zod";

/** Starts the names of the tools with which agents use a memory, as in "memory__faq__search". */
export const MEMORY_TOOL_PREFIX = "memory__";

export const MAX_MEMORY_TEXT = 200_000;
const PASSAGE_LENGTH = 1500;

export const memoryInputSchema = z.strictObject({
  id: z
    .string()
    .max(40)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Memory ids are lowercase slugs, such as "faq"'),
  name: z.string().trim().min(1).max(200),
  /** Tells agents what they can find here. */
  description: z.string().trim().min(1).max(1000),
  /** Turns text into vectors. Cannot change, because vectors of two models cannot be compared. */
  embedding: z.strictObject({
    provider: z.string().min(1),
    modelId: z.string().trim().min(1).max(200),
  }),
});

export const memoryEntryInputSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(MAX_MEMORY_TEXT),
});

export type MemoryInput = z.output<typeof memoryInputSchema>;
export type MemoryEntryInput = z.output<typeof memoryEntryInputSchema>;

export interface MemoryRecord extends MemoryInput {
  createdBy: string;
  createdAt: Date;
  entryCount: number;
}

export interface MemoryEntryRecord extends MemoryEntryInput {
  id: string;
  /** A person, or the agent that saved it. */
  createdBy: string;
  /** The execution that saved it, or null if a person did. */
  executionId: string | null;
  createdAt: Date;
}

export interface MemoryMatch {
  entryId: string;
  title: string;
  /** The passage that fits, which may be only a part of the entry. */
  text: string;
  /** How close it is in meaning, up to 1. */
  score: number;
}

/**
 * Splits a text into passages that are short enough to be found by what they say. Splits between
 * paragraphs if possible, or else between lines, sentences or words.
 */
export function splitText(text: string, maxLength = PASSAGE_LENGTH): string[] {
  const passages: string[] = [];
  let rest = text.trim();
  while (rest.length > maxLength) {
    const window = rest.slice(0, maxLength);
    // Not too early, so that a heading does not become a passage of its own.
    const cut = ["\n\n", "\n", ". ", " "]
      .map((separator) => window.lastIndexOf(separator) + separator.length)
      .find((end) => end > maxLength / 3);
    // Never between the two halves of a character such as an emoji.
    const end = cut ?? (/[\uD800-\uDBFF]$/.test(window) ? maxLength - 1 : maxLength);
    passages.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  if (rest) passages.push(rest);
  return passages;
}
