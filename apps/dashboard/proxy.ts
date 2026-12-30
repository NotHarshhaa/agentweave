import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isTrustedRequest } from "@/lib/request-guard";

export function proxy(request: NextRequest) {
  const trusted = isTrustedRequest(
    {
      method: request.method,
      host: request.headers.get("host"),
      origin: request.headers.get("origin"),
    },
    process.env.AGENTWEAVE_DASHBOARD_HOSTS,
  );
  if (trusted) return NextResponse.next();
  return NextResponse.json(
    { error: { code: "forbidden", message: "This address is not allowed to use the dashboard." } },
    { status: 403 },
  );
}
