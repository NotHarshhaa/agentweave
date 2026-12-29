import { defineEventHandler, getRouterParam } from "nitro/h3";
import { getRun } from "workflow/api";

export default defineEventHandler(async (event) => {
  const run = getRun(getRouterParam(event, "id")!);
  const status = await run.status;
  return { status, output: status === "completed" ? await run.returnValue : null };
});
