import type {
  EvaluationCase,
  EvaluationCaseResult,
  EvaluationCaseStatus,
  EvaluationChange,
} from "@agentweave/agent-core";
import { CheckIcon, MinusIcon, XIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { FailedPage } from "@/components/failed-page";
import { PageBody, PageHeader } from "@/components/page";
import { StopButton } from "@/components/stop-button";
import { TimeAgo } from "@/components/time-ago";
import { Badge } from "@agentweave/ui/components/badge";
import { getComparison, getEvaluationRun } from "@/lib/api";
import { checkLabels, valueOf } from "@/lib/checks";

export const metadata: Metadata = { title: "Test results" };

const statusLabels: Record<EvaluationCaseStatus, string> = {
  pending: "Not started",
  running: "Running",
  passed: "Passed",
  failed: "Failed",
  error: "No result",
};
const changeLabels: Partial<Record<EvaluationChange, string>> = {
  regressed: "Got worse",
  fixed: "Got better",
  changed: "Case has changed",
};

export default async function EvaluationRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [run, compared] = await Promise.all([getEvaluationRun(id), getComparison(id)]);
  if (!run.ok || !compared.ok) {
    return <FailedPage title="Test results" results={[run, compared]} />;
  }
  const { dataset, agentId, agentVersion, draft, status, counts, startedBy, createdAt, cases } =
    run.data;
  const { comparison } = compared.data;
  const changes = new Map(comparison?.cases.map(({ id: caseId, change }) => [caseId, change]));
  const facts = [
    ["Passed", `${counts.passed} of ${counts.total}`],
    ["Failed", String(counts.failed)],
    ["Got worse", comparison ? String(comparison.regressed) : "–"],
    ["Got better", comparison ? String(comparison.fixed) : "–"],
  ];
  return (
    <>
      <PageHeader title={dataset.name}>
        {status === "running" && <StopButton path={`/evaluation-runs/${id}`} />}
      </PageHeader>
      <PageBody>
        {status === "running" && <AutoRefresh everyMs={1500} />}
        <div className="flex flex-col gap-1">
          <h2 className="break-words font-semibold text-2xl tracking-tight">
            {agentId}
            {agentVersion !== null && ` version ${agentVersion}`}
            {draft && " (draft)"}
          </h2>
          <p className="text-muted-foreground text-sm">
            {status === "running"
              ? "Running, started"
              : status === "completed"
                ? "Tested"
                : "Cancelled, started"}{" "}
            by {startedBy} <TimeAgo date={createdAt} />
            {comparison && (
              <>
                {" · compared with "}
                <Link
                  href={`/evaluation-runs/${comparison.baselineId}`}
                  className="underline underline-offset-4"
                >
                  an earlier test
                </Link>
              </>
            )}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-4">
          {facts.map(([label, value]) => (
            <div key={label} className="flex flex-col gap-1 bg-background p-4">
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="font-medium text-lg tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <ul className="flex flex-col gap-3">
          {cases.map((result) => (
            <CaseResult
              key={result.id}
              result={result}
              input={dataset.cases.find((item) => item.id === result.id)?.input}
              change={changes.get(result.id)}
            />
          ))}
        </ul>
      </PageBody>
    </>
  );
}

function CaseResult({
  result: { id, status, output, error, executionId, durationMs, checks },
  input,
  change,
}: {
  result: EvaluationCaseResult;
  input: EvaluationCase["input"] | undefined;
  change: EvaluationChange | undefined;
}) {
  const changeLabel = change && changeLabels[change];
  return (
    <li className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto break-all font-mono">{id}</span>
        {changeLabel && (
          <Badge variant={change === "regressed" ? "destructive" : "outline"}>{changeLabel}</Badge>
        )}
        <Badge variant={status === "failed" ? "destructive" : "secondary"}>
          {statusLabels[status]}
        </Badge>
      </div>
      <p className="whitespace-pre-wrap break-words text-muted-foreground">{input?.prompt}</p>
      {output && <p className="line-clamp-6 whitespace-pre-wrap break-words">{output}</p>}
      {error && <p className="text-destructive">{error.message}</p>}
      <ul className="flex flex-col gap-1">
        {checks.map(({ check, passed, reason, executionId: judgeId }, index) => (
          <li key={index} className="flex items-start gap-2 text-xs">
            {passed === null ? (
              <MinusIcon aria-label="Not known" className="size-4 shrink-0" />
            ) : passed ? (
              <CheckIcon aria-label="Passed" className="size-4 shrink-0 text-emerald-600" />
            ) : (
              <XIcon aria-label="Failed" className="size-4 shrink-0 text-destructive" />
            )}
            <span className="min-w-0 break-words">
              {checkLabels[check.type]}: {valueOf(check)}
              {reason && <span className="block text-muted-foreground">{reason}</span>}
              {judgeId && (
                <Link href={`/runs/${judgeId}`} className="block underline underline-offset-4">
                  Open the judge&apos;s run
                </Link>
              )}
            </span>
          </li>
        ))}
      </ul>
      {executionId && (
        <p className="text-muted-foreground text-xs">
          <Link href={`/runs/${executionId}`} className="underline underline-offset-4">
            Open this run
          </Link>
          {durationMs !== null && ` · ${(durationMs / 1000).toFixed(1)} s`}
        </p>
      )}
    </li>
  );
}
