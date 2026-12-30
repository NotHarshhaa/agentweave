import type { Metadata } from "next";
import { BudgetsScreen } from "@/components/budgets-screen";
import { FailedPage } from "@/components/failed-page";
import { OrganizationTabs, pickOrganization } from "@/components/organization-tabs";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { getBudgets, getCurrentProject, getMe } from "@/lib/api";

export const metadata: Metadata = { title: "Budgets" };

type Query = Record<string, string | string[] | undefined>;

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, me, project] = await Promise.all([searchParams, getMe(), getCurrentProject()]);
  if (!me.ok) return <FailedPage title="Budgets" results={[me]} />;
  const organization = pickOrganization(me.data, query.organization, project?.organization.id);
  const budgets = organization && (await getBudgets(organization.id));
  if (budgets && !budgets.ok) return <FailedPage title="Budgets" results={[budgets]} />;
  return (
    <>
      <PageHeader title="Budgets" />
      <PageBody>
        {organization && budgets ? (
          <>
            <OrganizationTabs me={me.data} path="/budgets" active={organization.id} />
            <p className="max-w-prose text-muted-foreground text-sm">
              Before every model call, the worker checks the budgets. When one is used up, runs stop
              and new ones are refused. Calls that are already under way finish, so the cost can end
              up a little higher. Days and months start at midnight UTC.
            </p>
            <BudgetsScreen
              key={organization.id}
              organization={organization}
              budgets={budgets.data.budgets}
              isAdmin={me.data.role === "admin"}
            />
          </>
        ) : (
          <Problem problem="forbidden" />
        )}
      </PageBody>
    </>
  );
}
