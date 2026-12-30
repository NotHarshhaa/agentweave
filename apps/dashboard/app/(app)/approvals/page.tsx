import type { Metadata } from "next";
import Link from "next/link";
import { ApprovalButtons } from "@/components/approval-buttons";
import { AutoRefresh } from "@/components/auto-refresh";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import { TimeAgo } from "@/components/time-ago";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@agentweave/ui/components/card";
import { getPendingApprovals } from "@/lib/api";

export const metadata: Metadata = { title: "Approvals" };

export default async function ApprovalsPage() {
  const result = await getPendingApprovals();
  return (
    <>
      <PageHeader title="Approvals" />
      <PageBody>
        {result.ok ? (
          <>
            <AutoRefresh />
            {result.data.approvals.length === 0 && (
              <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground text-sm">
                Nothing is waiting for you. Tool calls that need approval appear here.
              </p>
            )}
            {result.data.approvals.map(({ id, executionId, toolName, input, requestedAt }) => (
              <Card key={id}>
                <CardHeader>
                  <CardTitle className="font-mono text-sm">{toolName}</CardTitle>
                  <CardDescription>
                    Asked <TimeAgo date={requestedAt} /> in{" "}
                    <Link href={`/runs/${executionId}`} className="underline underline-offset-4">
                      this run
                    </Link>
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 font-mono text-xs">
                    {JSON.stringify(input, null, 2)}
                  </pre>
                  <ApprovalButtons approvalId={id} toolName={toolName} />
                </CardContent>
              </Card>
            ))}
          </>
        ) : (
          <Problem problem={result.problem} />
        )}
      </PageBody>
    </>
  );
}
