import { chooseProject } from "@/lib/session";

/** Remembers the project that the user works in. The API checks whether they may use it. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  if (typeof body?.id !== "string" || !/^[a-z0-9-]{1,60}$/.test(body.id)) {
    return Response.json(
      { error: { code: "invalid_request", message: "Name a project." } },
      { status: 400 },
    );
  }
  await chooseProject(body.id);
  return new Response(null, { status: 204 });
}
