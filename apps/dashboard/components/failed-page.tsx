import { notFound } from "next/navigation";
import { PageBody, PageHeader } from "@/components/page";
import { Problem } from "@/components/problem";
import type { ApiResult } from "@/lib/api";

/** Says why a page has nothing to show, from the results of its requests. */
export function FailedPage({ title, results }: { title: string; results: ApiResult<unknown>[] }) {
  const failed = results.find((result) => !result.ok);
  if (failed?.problem === "not_found") notFound();
  return (
    <>
      <PageHeader title={title} />
      <PageBody>{failed && <Problem problem={failed.problem} />}</PageBody>
    </>
  );
}
