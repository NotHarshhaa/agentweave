import type { Metadata } from "next";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { TeamScreen } from "@/components/team-screen";
import { getInvites, getUsers } from "@/lib/api";

export const metadata: Metadata = { title: "Users" };

export default async function TeamPage() {
  const [users, invites] = await Promise.all([getUsers(), getInvites()]);
  if (!users.ok || !invites.ok) return <FailedPage title="Users" results={[users, invites]} />;
  return (
    <>
      <PageHeader title="Users" />
      <PageBody>
        <p className="max-w-prose text-muted-foreground text-sm">
          Everybody with an account. Members use the projects of their organizations. Admins manage
          the whole installation, with all organizations, users, model prices and MCP servers.
        </p>
        <TeamScreen users={users.data.users} invites={invites.data.invites} />
      </PageBody>
    </>
  );
}
