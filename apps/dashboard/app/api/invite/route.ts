import { forward } from "@/lib/forward";

/** Says what a link is for. */
export async function POST(request: Request) {
  return forward("/auth/invite", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await request.text(),
  });
}
