import { forward } from "@/lib/forward";

type Context = { params: Promise<{ path: string[] }> };

/** Passes requests from the dashboard's pages on to the HTTP API. */
async function handle(request: Request, { params }: Context): Promise<Response> {
  const { path } = await params;
  // Such a part would be resolved away, and could leave the API's address.
  if (path.some((part) => /^\.{1,2}$/.test(part))) return new Response(null, { status: 404 });
  // The answers contain session tokens, which scripts in the browser must never see.
  if (path[0] === "auth") return new Response(null, { status: 404 });

  const headers = new Headers();
  for (const name of ["content-type", "last-event-id"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const { search } = new URL(request.url);
  const body = request.method === "GET" ? "" : await request.text();
  return forward(`/${path.map(encodeURIComponent).join("/")}${search}`, {
    method: request.method,
    headers,
    ...(body && { body }),
    // Closes event streams to the API when the browser leaves the page.
    signal: request.signal,
  });
}

export { handle as DELETE, handle as GET, handle as POST, handle as PUT };
