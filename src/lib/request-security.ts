const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function isTrustedSameOriginRequest(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "same-origin" || fetchSite === "none") return true;

  const origin = request.headers.get("origin");
  if (!origin) return false;

  try {
    const originUrl = new URL(origin);
    const requestUrl = new URL(request.url);
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const host = forwardedHost || request.headers.get("host") || requestUrl.host;
    const expectedUrl = new URL(`${requestUrl.protocol}//${host}`);
    if (originUrl.origin === expectedUrl.origin) return true;
    return (
      LOOPBACK_HOSTS.has(originUrl.hostname) &&
      LOOPBACK_HOSTS.has(expectedUrl.hostname) &&
      originUrl.port === expectedUrl.port
    );
  } catch {
    return false;
  }
}
