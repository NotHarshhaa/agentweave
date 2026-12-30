import type { Metadata } from "next";
import Link from "next/link";
import { ConversationStart } from "@/components/conversation-start";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { TimeAgo } from "@/components/time-ago";
import { getAgents, getConversations } from "@/lib/api";

export const metadata: Metadata = { title: "Conversations" };

export default async function ConversationsPage() {
  const [conversations, agents] = await Promise.all([getConversations(), getAgents()]);
  if (!conversations.ok || !agents.ok) {
    return <FailedPage title="Conversations" results={[conversations, agents]} />;
  }
  const names = new Map(agents.data.agents.map(({ id, name }) => [id, name]));
  const list = conversations.data.conversations;
  return (
    <>
      <PageHeader title="Conversations" />
      <PageBody>
        <section className="mx-auto flex w-full max-w-3xl flex-col gap-6 pt-6">
          <div className="flex flex-col gap-1 text-center">
            <h2 className="font-semibold text-3xl tracking-tight">Talk to an agent</h2>
            <p className="text-muted-foreground">It remembers what you have said before.</p>
          </div>
          <ConversationStart
            agents={agents.data.agents
              .filter(({ published }) => published)
              .map(({ id, name }) => ({ id, name }))}
          />
        </section>
        {list.length > 0 && (
          <ul className="flex flex-col gap-2">
            {list.map(({ id, title, agentId, createdBy, updatedAt }) => (
              <li
                key={id}
                className="relative flex items-center gap-3 rounded-lg border px-4 py-3 text-sm focus-within:border-ring hover:border-ring"
              >
                <Link
                  href={`/conversations/${id}`}
                  className="min-w-0 flex-1 truncate outline-none after:absolute after:inset-0"
                >
                  {title || "New conversation"}
                </Link>
                <span className="hidden max-w-48 truncate text-muted-foreground text-xs sm:inline">
                  {createdBy} with {names.get(agentId) ?? agentId}
                </span>
                <span className="shrink-0 text-muted-foreground text-xs">
                  <TimeAgo date={updatedAt} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </PageBody>
    </>
  );
}
