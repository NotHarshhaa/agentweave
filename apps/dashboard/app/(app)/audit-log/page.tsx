import type { Metadata } from "next";
import Link from "next/link";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { TimeAgo } from "@/components/time-ago";
import { Button } from "@agentweave/ui/components/button";
import { getAuditEvents } from "@/lib/api";
import type { AuditEvent } from "@/lib/types";

export const metadata: Metadata = { title: "Audit log" };

const LIMIT = 50;

type Query = Record<string, string | string[] | undefined>;

export default async function AuditLogPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { before } = await searchParams;
  const older = typeof before === "string" && /^\d+$/.test(before) ? before : null;
  const events = await getAuditEvents(
    new URLSearchParams({ limit: String(LIMIT), ...(older && { before: older }) }),
  );
  if (!events.ok) return <FailedPage title="Audit log" results={[events]} />;
  const list = events.data.events;
  return (
    <>
      <PageHeader title="Audit log" />
      <PageBody>
        <p className="max-w-prose text-muted-foreground text-sm">
          Who changed what, newest first. What people and agents said is not in here, and neither
          are secrets.
        </p>
        {list.length === 0 ? (
          <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground text-sm">
            Nothing {older ? "older than this" : "has changed yet"}.
          </p>
        ) : (
          <ol className="divide-y rounded-lg border">
            {list.map((event) => (
              <Entry key={event.id} event={event} />
            ))}
          </ol>
        )}
        <div className="flex gap-2">
          {older && (
            <Button asChild size="sm" variant="outline">
              <Link href="/audit-log">Newest</Link>
            </Button>
          )}
          {list.length === LIMIT && (
            <Button asChild size="sm" variant="outline">
              <Link href={`/audit-log?before=${list.at(-1)!.id}`}>Older</Link>
            </Button>
          )}
        </div>
      </PageBody>
    </>
  );
}

function Entry({ event }: { event: AuditEvent }) {
  const { actor, action, target, projectId, organizationId, details, at } = event;
  const facts = Object.entries(details).filter(([, value]) => value !== null);
  return (
    <li className="flex flex-col gap-1 p-4 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-medium">{actor.name}</span>
        {actor.type === "api_key" && <span className="text-muted-foreground text-xs">API key</span>}
        <span className="font-mono text-xs">{action}</span>
        {target && (
          <span className="min-w-0 break-all font-mono text-muted-foreground text-xs">
            {target}
          </span>
        )}
        <span className="ml-auto text-muted-foreground text-xs">
          <TimeAgo date={at} />
        </span>
      </div>
      {(facts.length > 0 || projectId || organizationId) && (
        <div className="flex flex-wrap gap-x-4 text-muted-foreground text-xs">
          {(projectId ?? organizationId) && (
            <span>{projectId ? `Project ${projectId}` : `Organization ${organizationId}`}</span>
          )}
          {facts.map(([name, value]) => (
            <span key={name} className="break-all">
              {name}: {typeof value === "string" ? value : JSON.stringify(value)}
            </span>
          ))}
        </div>
      )}
    </li>
  );
}
