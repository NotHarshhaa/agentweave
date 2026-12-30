import { forward } from "@/lib/forward";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return forward(`/agents/${encodeURIComponent(id)}/executions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await request.text(),
  });
}
