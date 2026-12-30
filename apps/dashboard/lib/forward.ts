import "server-only";
import { callApi } from "./api";

/** Passes a browser's request on to the HTTP API, and the answer back as it arrives. */
export async function forward(path: string, init: RequestInit): Promise<Response> {
  let upstream: Response;
  try {
    upstream = await callApi(path, init);
  } catch {
    return Response.json(
      { error: { code: "api_unreachable", message: "The AgentWeave API is not running." } },
      { status: 502 },
    );
  }
  const headers = new Headers({ "cache-control": "no-store" });
  // The second tells proxies such as nginx not to hold back event streams.
  for (const name of ["content-type", "x-accel-buffering"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
