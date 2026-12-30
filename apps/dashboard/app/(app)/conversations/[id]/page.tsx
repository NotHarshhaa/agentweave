import type { Metadata } from "next";
import { ConversationScreen } from "@/components/conversation-screen";
import { FailedPage } from "@/components/failed-page";
import { getAgents, getConversation } from "@/lib/api";

export const metadata: Metadata = { title: "Conversation" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [conversation, agents] = await Promise.all([getConversation(id), getAgents()]);
  if (!conversation.ok || !agents.ok) {
    return <FailedPage title="Conversation" results={[conversation, agents]} />;
  }
  const agent = agents.data.agents.find((other) => other.id === conversation.data.agentId);
  return <ConversationScreen conversation={conversation.data} agentName={agent?.name ?? null} />;
}
