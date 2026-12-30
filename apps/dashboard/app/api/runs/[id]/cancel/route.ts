import { forward } from "@/lib/forward";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return forward(`/executions/${encodeURIComponent(id)}/cancel`, { method: "POST" });
}
