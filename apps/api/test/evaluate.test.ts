import { expect, it, vi } from "vitest";
import { evaluate } from "../src/evaluate.js";

const env = { AGENTWEAVE_API_KEY: "aw_key", AGENTWEAVE_API_URL: "http://api/" };
const check = { type: "contains", value: "2" };
const cases = [
  { id: "good", status: "passed", error: null, checks: [{ check, passed: true, reason: null }] },
  { id: "bad", status: "failed", error: null, checks: [{ check, passed: false, reason: null }] },
];
const completed = { id: "r2", status: "completed", counts: { total: 2, passed: 1 }, cases };
const compared = (regressed: number) => ({
  comparison: {
    baselineId: "r1",
    regressed,
    fixed: 0,
    cases: [{ id: "bad", change: regressed ? "regressed" : "same" }],
  },
});

/** Answers with one item after the other. Numbers are statuses, and null is a lost connection. */
async function run(args: string[], ...answers: (object | number | null)[]) {
  const lines: string[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const answer = answers.shift();
    if (answer == null) throw new TypeError("fetch failed");
    if (typeof answer === "number") {
      return Response.json({ error: { message: `Error ${answer}` } }, { status: answer });
    }
    return Response.json(answer);
  });
  const print = (line: string) => void lines.push(line);
  const code = await evaluate({ args, env, print, fetch, pollMs: 0 });
  return { code, output: lines.join("\n"), fetch };
}

it("waits for the run and fails if something got worse", async () => {
  const running = { ...completed, status: "running" };
  // The API may be away for a moment in between.
  const answers = [{ runId: "r2" }, running, null, 503, completed];
  const { code, output, fetch } = await run(["support", "bot", "--draft"], ...answers, compared(1));
  expect(code).toBe(1);
  expect(output).toContain("FAILED  bad  (regressed)\n          contains: 2");
  expect(output).toContain("1 of 2 passed (50%), 1 regressed, 0 fixed since run r1");
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe("http://api/api/v1/datasets/support/runs");
  expect(init).toMatchObject({
    body: JSON.stringify({ agentId: "bot", draft: true }),
    headers: { authorization: "Bearer aw_key" },
  });
});

it.each([
  [[], 0],
  [["--min", "50"], 0],
  [["--min", "51"], 1],
])("checks how many passed with %j", async (options, code) => {
  const args = ["support", "bot", ...options];
  expect((await run(args, { runId: "r2" }, completed, compared(0))).code).toBe(code);
});

it("needs no earlier run, and can print JSON", async () => {
  const answers = [{ runId: "r2" }, completed, { comparison: null }];
  const { code, output } = await run(["support", "bot", "--json"], ...answers);
  expect(code).toBe(0);
  expect(JSON.parse(output)).toEqual({ run: completed, comparison: null });
});

it("exits with 2 if it could not test", async () => {
  expect(await run(["support"])).toMatchObject({ code: 2 });
  expect(await run(["support", "bot", "--min", "lots"])).toMatchObject({ code: 2 });
  expect(await run(["support", "bot", "--unknown"])).toMatchObject({ code: 2 });
  expect(await run(["support", "bot"], 404)).toMatchObject({ code: 2, output: "Error 404" });
  expect(await run(["support", "bot"], null)).toMatchObject({ code: 2 });
  const cancelled = { ...completed, status: "cancelled" };
  expect(await run(["support", "bot"], { runId: "r2" }, cancelled)).toMatchObject({ code: 2 });
  expect(await evaluate({ args: ["support", "bot"], env: {}, print: () => {} })).toBe(2);
});
