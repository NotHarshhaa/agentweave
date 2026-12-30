"use client";

import { Composer } from "@/components/composer";
import { send } from "@/lib/client";

/** Begins a conversation with its first message. */
export function ConversationStart({ agents }: { agents: { id: string; name: string }[] }) {
  return (
    <Composer
      agents={agents}
      start={async (agentId, prompt) => {
        const { id } = await send<{ id: string }>("POST", "/conversations", { agentId });
        try {
          await send("POST", `/conversations/${id}/messages`, { prompt });
        } catch (error) {
          // Nothing was said, so there is nothing to keep.
          await send("DELETE", `/conversations/${id}`).catch(() => {});
          throw error;
        }
        return `/conversations/${id}`;
      }}
    />
  );
}
