import type { Metadata } from "next";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { TeamScreen } from "@/components/team-screen";
import { getInvites, getUsers } from "@/lib/api";

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage() {
  const [users, invites] = await Promise.all([getUsers(), getInvites()]);
  if (!users.ok || !invites.ok) return <FailedPage title="Team" results={[users, invites]} />;
  return (
    <>
      <PageHeader title="Team" />
      <PageBody>
        <p className="max-w-prose text-muted-foreground text-sm">
          Members build and run agents, and decide about tool calls. Admins also manage users, API
          keys and MCP servers.
        </p>
        <TeamScreen users={users.data.users} invites={invites.data.invites} />
      </PageBody>
    </>
  );
}
