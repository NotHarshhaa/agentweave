import type { ExecutionError, ExecutionStatus, HistoryMessage } from "./execution.js";

/** How much of a conversation a new message is answered with. Older turns are left out. */
export const MAX_HISTORY_TURNS = 50;
export const MAX_HISTORY_CHARACTERS = 60_000;

/** One message and the agent's answer to it. */
export interface ConversationTurnRecord {
  executionId: string;
  prompt: string;
  status: ExecutionStatus;
  output: string | null;
  error: ExecutionError | null;
  createdAt: Date;
}

export interface ConversationSummary {
  id: string;
  agentId: string;
  title: string;
  createdBy: string;
  createdAt: Date;
  /** When the last message was sent. */
  updatedAt: Date;
}

export interface ConversationRecord extends ConversationSummary {
  /** Oldest first. */
  turns: ConversationTurnRecord[];
}

/**
 * What the agent is reminded of when the next message arrives: the latest turns that fit. Turns
 * without an answer are left out, because models expect messages and answers to alternate.
 */
export function buildHistory(
  turns: readonly Pick<ConversationTurnRecord, "prompt" | "status" | "output">[],
): HistoryMessage[] {
  const history: HistoryMessage[] = [];
  let characters = 0;
  for (const { prompt, status, output } of turns.toReversed()) {
    if (status !== "completed" || !output) continue;
    characters += prompt.length + output.length;
    if (characters > MAX_HISTORY_CHARACTERS || history.length >= 2 * MAX_HISTORY_TURNS) break;
    history.unshift({ role: "user", text: prompt }, { role: "assistant", text: output });
  }
  return history;
}
