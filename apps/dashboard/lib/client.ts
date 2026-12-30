/** Calls the API from the browser, through the dashboard. Throws with a message for the user. */
export async function send<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  return request<T>(method, `/api/v1${path}`, body);
}

/** Calls one of the dashboard's own addresses. */
export async function request<T = unknown>(
  method: string,
  url: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(url, {
    method,
    ...(body !== undefined && {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const answer = (await response.json().catch(() => null)) as
    (T & { error?: { message?: string } }) | null;
  if (response.status === 401 && url.startsWith("/api/v1/")) {
    // The session has ended, or an admin ended it.
    window.location.assign("/sign-in");
  }
  if (!response.ok) throw new Error(answer?.error?.message ?? "Something went wrong.");
  return answer as T;
}

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";
