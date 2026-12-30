import { parseArgs } from "node:util";
import type {
  EvaluationChange,
  EvaluationComparison,
  EvaluationRunRecord,
} from "@agentweave/agent-core";

const USAGE = `Usage: pnpm evaluate <dataset> <agent> [options]

Tests an agent with a dataset, and compares the results with an earlier run. Needs the API and the
worker, AGENTWEAVE_API_KEY, and AGENTWEAVE_API_URL if the API is not at http://127.0.0.1:3000.

  --draft           Test the draft instead of the published version
  --min <percent>   Fail if fewer of the cases pass
  --baseline <run>  Compare with this run, instead of the last one that was no draft
                    and had a result for every case
  --json            Print the run and the comparison as JSON

Exits with 1 if a case has regressed or too few pass, and with 2 if the test could not be run.`;

export interface EvaluateOptions {
  args: string[];
  env: Record<string, string | undefined>;
  print?: (line: string) => void;
  fetch?: typeof globalThis.fetch;
  pollMs?: number;
}

/** So often in a row may the API fail to answer while the run goes on, for example in a restart. */
const MAX_FAILED_POLLS = 10;

/** The command for CI. Returns its exit code. */
export async function evaluate(options: EvaluateOptions): Promise<0 | 1 | 2> {
  const { print = console.log } = options;
  try {
    return await run({ ...options, print });
  } catch (error) {
    print(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

async function run({
  args,
  env,
  print,
  fetch = globalThis.fetch,
  pollMs = 1000,
}: EvaluateOptions & { print: (line: string) => void }): Promise<0 | 1 | 2> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      draft: { type: "boolean", default: false },
      min: { type: "string" },
      baseline: { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    print(USAGE);
    return 0;
  }
  const [datasetId, agentId, ...others] = positionals;
  if (!datasetId || !agentId || others.length > 0) throw new Error(USAGE);
  const min = values.min === undefined ? 0 : Number(values.min);
  if (!(min >= 0 && min <= 100) || values.min === "") {
    throw new Error("--min needs a percentage from 0 to 100.");
  }
  const key = env.AGENTWEAVE_API_KEY;
  if (!key) throw new Error("Set AGENTWEAVE_API_KEY. Create a key with: pnpm api-key create ci");
  const baseUrl = (env.AGENTWEAVE_API_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");

  const call = async <T>(path: string, body?: unknown): Promise<T> => {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/v1${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (cause) {
      throw new Unavailable(`The API at ${baseUrl} cannot be reached.`, { cause });
    }
    if (response.ok) return (await response.json()) as T;
    const answer = (await response.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    const message = answer?.error?.message ?? `The API answered with ${response.status}.`;
    throw response.status >= 500 ? new Unavailable(message) : new Error(message);
  };

  const path = `/datasets/${encodeURIComponent(datasetId)}/runs`;
  const { runId } = await call<{ runId: string }>(path, { agentId, draft: values.draft });
  if (!values.json) print(`Testing "${agentId}" with "${datasetId}" (run ${runId})`);

  let result: EvaluationRunRecord | undefined;
  for (let failed = 0; result?.status !== "completed";) {
    try {
      result = await call<EvaluationRunRecord>(`/evaluation-runs/${runId}`);
      failed = 0;
    } catch (error) {
      if (!(error instanceof Unavailable) || ++failed >= MAX_FAILED_POLLS) throw error;
    }
    if (result?.status === "cancelled") throw new Error("Somebody cancelled the run.");
    if (result?.status !== "completed") await new Promise((done) => setTimeout(done, pollMs));
  }

  const query = values.baseline ? `?baseline=${encodeURIComponent(values.baseline)}` : "";
  const { comparison } = await call<{ comparison: EvaluationComparison | null }>(
    `/evaluation-runs/${runId}/comparison${query}`,
  );
  const percent = (result.counts.passed / result.counts.total) * 100;
  const tooFew = percent < min;
  if (values.json) print(JSON.stringify({ run: result, comparison }, null, 2));
  else report(result, comparison, percent, print);
  if (!values.json && tooFew) print(`Fewer than ${min}% of the cases passed.`);
  return tooFew || (comparison?.regressed ?? 0) > 0 ? 1 : 0;
}

class Unavailable extends Error {}

const changeLabels: Record<EvaluationChange, string> = {
  regressed: "  (regressed)",
  fixed: "  (fixed)",
  changed: "  (case has changed)",
  new: "  (new)",
  same: "",
};

function report(
  { cases, counts }: EvaluationRunRecord,
  comparison: EvaluationComparison | null,
  percent: number,
  print: (line: string) => void,
): void {
  for (const { id, status, checks, error } of cases) {
    const change = comparison?.cases.find((other) => other.id === id)?.change ?? "same";
    print(`${status.toUpperCase().padEnd(7)} ${id}${changeLabels[change]}`);
    if (error) print(`          ${error.message}`);
    for (const { check, passed, reason } of checks) {
      if (passed || error) continue;
      const wanted = "value" in check ? check.value : "tool" in check ? check.tool : check.criteria;
      print(`          ${check.type}: ${wanted}${reason ? ` - ${reason}` : ""}`);
    }
  }
  const compared = comparison
    ? `, ${comparison.regressed} regressed, ${comparison.fixed} fixed since run ${comparison.baselineId}`
    : ", no earlier run to compare with";
  print(`${counts.passed} of ${counts.total} passed (${Math.floor(percent)}%)${compared}`);
}
