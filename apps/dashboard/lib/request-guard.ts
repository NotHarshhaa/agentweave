/**
 * The dashboard has no login and acts with its own API key, so it must only answer its own pages.
 * Checking the host stops other sites that point their domain at this machine, and checking the
 * origin stops them from sending requests here.
 */
export function isTrustedRequest(
  request: { method: string; host: string | null; origin: string | null },
  allowedHosts: string | undefined,
): boolean {
  const { method, host, origin } = request;
  if (!host) return false;
  const extra = (allowedHosts ?? "").split(",").map((name) => name.trim().toLowerCase());
  const { hostname } = parse(`http://${host}`) ?? {};
  if (!hostname) return false;
  const known = ["localhost", "127.0.0.1", "[::1]", ...extra.filter(Boolean)];
  if (!known.includes(hostname)) return false;
  if (method === "GET" || method === "HEAD") return true;
  return origin !== null && parse(origin)?.host === host.toLowerCase();
}

function parse(url: string): URL | null {
  return URL.canParse(url) ? new URL(url) : null;
}
