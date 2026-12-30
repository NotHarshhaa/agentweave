import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { TraceView } from "@/components/trace-view";
import { Button } from "@agentweave/ui/components/button";
import { getRun, getTrace } from "@/lib/api";
import { isActive } from "@/lib/types";

export const metadata: Metadata = { title: "Trace" };

export default async function TracePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [run, trace] = await Promise.all([getRun(id), getTrace(id)]);
  if (!run.ok || !trace.ok) return <FailedPage title="Trace" results={[run, trace]} />;
  return (
    <>
      <PageHeader title={`Trace: ${run.data.input.prompt}`}>
        <Button asChild size="sm" variant="outline">
          <Link href={`/runs/${id}`}>Show run</Link>
        </Button>
      </PageHeader>
      <PageBody>
        {isActive(run.data.status) && <AutoRefresh />}
        <TraceView trace={trace.data} until={new Date().toISOString()} />
      </PageBody>
    </>
  );
}
