import type { Metadata } from "next";
import { FailedPage } from "@/components/failed-page";
import { OrganizationForm } from "@/components/organization-form";
import { OrganizationMembers } from "@/components/organization-members";
import { OrganizationProjects } from "@/components/organization-projects";
import { OrganizationTabs, pickOrganization } from "@/components/organization-tabs";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { getCurrentProject, getInvites, getMe, getOrganization } from "@/lib/api";

export const metadata: Metadata = { title: "Organization" };

type Query = Record<string, string | string[] | undefined>;

export default async function OrganizationPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, me, project] = await Promise.all([searchParams, getMe(), getCurrentProject()]);
  if (!me.ok) return <FailedPage title="Organization" results={[me]} />;
  const chosen = pickOrganization(me.data, query.organization, project?.organization.id);
  if (!chosen) {
    return (
      <>
        <PageHeader title="Organization" />
        <PageBody>
          <Problem problem="forbidden" />
        </PageBody>
      </>
    );
  }
  const [organization, invites] = await Promise.all([
    getOrganization(chosen.id),
    getInvites(chosen.id),
  ]);
  if (!organization.ok || !invites.ok) {
    return <FailedPage title="Organization" results={[organization, invites]} />;
  }
  const { data } = organization;
  return (
    <>
      <PageHeader title={data.name} />
      <PageBody>
        <OrganizationTabs me={me.data} path="/organization" active={data.id} />
        <p className="max-w-prose text-muted-foreground text-sm">
          An organization groups people and projects. Each project has its own agents, workflows,
          runs, conversations, memories, datasets and API keys. Members can use all projects of
          their organization, and nothing outside of it.
        </p>
        <OrganizationProjects key={`projects-${data.id}`} organization={data} />
        <OrganizationMembers
          key={`members-${data.id}`}
          organization={data}
          invites={invites.data.invites}
        />
        {me.data.role === "admin" && <OrganizationForm />}
      </PageBody>
    </>
  );
}
