import { callApi } from "@/lib/api";
import { clearSession, setSession } from "@/lib/session";

/** Ways to sign in. Each has the same name in the API. */
const actions = ["sign-in", "join", "reset"];

/** Signs somebody in, and keeps the session's token in a cookie instead of passing it on. */
export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (!actions.includes(action)) return new Response(null, { status: 404 });
  const response = await call(`/auth/${action}`, await request.text());
  if (!response.ok) return response;
  const { token, expiresAt } = (await response.json()) as { token: string; expiresAt: string };
  await setSession(token, expiresAt);
  return new Response(null, { status: 204 });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ action: string }> },
) {
  if ((await params).action !== "current") return new Response(null, { status: 404 });
  // The browser forgets the session even if the API cannot be reached.
  await call("/me/sign-out", "");
  await clearSession();
  return new Response(null, { status: 204 });
}

async function call(path: string, body: string): Promise<Response> {
  try {
    const headers = { "content-type": "application/json" };
    const response = await callApi(path, { method: "POST", headers, body });
    return new Response(response.status === 204 ? null : await response.text(), {
      status: response.status,
      headers: { ...headers, "cache-control": "no-store" },
    });
  } catch {
    const error = { code: "api_unreachable", message: "The AgentWeave API is not running." };
    return Response.json({ error }, { status: 502 });
  }
}
