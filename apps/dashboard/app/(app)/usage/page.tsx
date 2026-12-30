import type { Metadata } from "next";
import Link from "next/link";
import { BudgetMeter } from "@/components/budget-meter";
import { FailedPage } from "@/components/failed-page";
import { LinkTabs } from "@/components/link-tabs";
import { PageBody, PageHeader } from "@/components/page";
import { UsageChart } from "@/components/usage-chart";
import { Stat, UsageTables } from "@/components/usage-tables";
import { Alert, AlertDescription, AlertTitle } from "@agentweave/ui/components/alert";
import { formatCost, formatNumber } from "@agentweave/ui/run/format";
import { getCurrentProject, getMe, getUsage } from "@/lib/api";

export const metadata: Metadata = { title: "Usage" };

const PERIODS = [7, 30, 90];

type Query = Record<string, string | string[] | undefined>;

export default async function UsagePage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const days = PERIODS.find((period) => String(period) === query.days) ?? 30;
  const [project, me] = await Promise.all([getCurrentProject(), getMe()]);
  const organization = project?.organization.role === "admin" ? project.organization : null;
  const whole = query.scope === "organization" && organization !== null;
  const usage = await getUsage(days, whole ? organization.id : undefined);
  if (!usage.ok) return <FailedPage title="Usage" results={[usage]} />;

  const { totals, agents, budgets = [] } = usage.data;
  const runs = agents.reduce((sum, agent) => sum + agent.runs, 0);
  const failed = agents.reduce((sum, agent) => sum + agent.failed, 0);
  const href = (period: number, organizationWide: boolean) =>
    `/usage?days=${period}${organizationWide ? "&scope=organization" : ""}`;
  return (
    <>
      <PageHeader title="Usage" />
      <PageBody>
        <div className="flex flex-wrap gap-3">
          <LinkTabs
            label="Period"
            items={PERIODS.map((period) => ({
              href: href(period, whole),
              label: `${period} days`,
              active: period === days,
            }))}
          />
          {organization && (
            <LinkTabs
              label="Scope"
              items={[
                { href: href(days, false), label: project!.name, active: !whole },
                { href: href(days, true), label: `All of ${organization.name}`, active: whole },
              ]}
            />
          )}
        </div>
        {totals.callsWithoutPrice > 0 && (
          <Alert>
            <AlertTitle>
              {formatNumber(totals.callsWithoutPrice)} of {formatNumber(totals.calls)} model calls
              have no cost
            </AlertTitle>
            <AlertDescription>
              <p>
                Their models have no price yet, so these calls are missing from the cost and do not
                count towards budgets.{" "}
                {me.ok && me.data.role === "admin" ? (
                  <Link href="/prices" className="underline underline-offset-4">
                    Set model prices
                  </Link>
                ) : (
                  "An admin can set model prices."
                )}
              </p>
            </AlertDescription>
          </Alert>
        )}
        <div className="grid gap-px border bg-border sm:grid-cols-3">
          <Stat inverse label="Cost" value={formatCost(totals.cost)} note={`Last ${days} days`} />
          <Stat
            label="Runs"
            value={formatNumber(runs)}
            note={runs > 0 && `${Math.round((failed / runs) * 100)}% failed`}
          />
          <Stat
            label="Tokens"
            value={formatNumber(totals.inputTokens + totals.outputTokens)}
            note={`${formatNumber(totals.inputTokens)} in, ${formatNumber(totals.outputTokens)} out`}
          />
        </div>
        <UsageChart days={usage.data.days} />
        {budgets.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="section-title">Budgets</h2>
            <ul className="divide-y rounded-lg border">
              {budgets.map((budget) => (
                <li key={budget.id} className="p-4">
                  <BudgetMeter budget={budget} />
                </li>
              ))}
            </ul>
          </section>
        )}
        <UsageTables usage={usage.data} byProject={whole} />
      </PageBody>
    </>
  );
}
