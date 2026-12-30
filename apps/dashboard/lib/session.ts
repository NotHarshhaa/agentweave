import "server-only";
import { cookies, headers } from "next/headers";

const COOKIE = "agentweave_session";

export async function getSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(COOKIE)?.value;
}

/** Signs the browser in. Scripts on the page cannot read the cookie. */
export async function setSession(token: string, expiresAt: string): Promise<void> {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    // Links from other sites work, but their forms and scripts cannot act as the user.
    sameSite: "lax",
    secure: (await headers()).get("x-forwarded-proto") === "https",
    path: "/",
    expires: new Date(expiresAt),
  });
}

export async function clearSession(): Promise<void> {
  (await cookies()).delete(COOKIE);
}
