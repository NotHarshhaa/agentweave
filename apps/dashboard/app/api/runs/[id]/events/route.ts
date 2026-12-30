import { forward } from "@/lib/forward";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const lastEventId = request.headers.get("last-event-id");
  const after = new URL(request.url).searchParams.get("after") ?? "0";
  const query = new URLSearchParams({ after });
  return forward(`/executions/${encodeURIComponent(id)}/events?${query}`, {
    headers: lastEventId ? { "last-event-id": lastEventId } : {},
    // Closes the stream to the API when the browser leaves the page.
    signal: request.signal,
  });
}
