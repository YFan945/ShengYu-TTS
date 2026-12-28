const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

function requestAuthority(request: Request): URL | null {
  try {
    const url = new URL(request.url);
    const host = request.headers.get("host") || url.host;
    if (/[\s,\\/@?#]/.test(host)) return null;
    const authority = new URL(url.protocol + "//" + host);
    if (LOOPBACK_HOSTS.has(authority.hostname)) return authority;
    // Public deployments must be protected by an authenticated reverse proxy.
    const configured = process.env.SHENGYU_TRUSTED_ORIGIN;
    if (!configured) return null;
    const trusted = new URL(configured);
    return trusted.protocol === "https:" && trusted.host === authority.host ? trusted : null;
  } catch {
    return null;
  }
}

function isMatchingOrigin(originHeader: string, authority: URL): boolean {
  try {
    const source = new URL(originHeader);
    return source.origin === authority.origin || (
      LOOPBACK_HOSTS.has(source.hostname) && LOOPBACK_HOSTS.has(authority.hostname) &&
      source.protocol === authority.protocol && source.port === authority.port
    );
  } catch {
    return false;
  }
}

export function isTrustedSameOriginRequest(request: Request): boolean {
  const authority = requestAuthority(request);
  if (!authority) return false;
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const source = new URL(origin);
      return origin === source.origin && isMatchingOrigin(origin, authority);
    } catch {
      return false;
    }
  }
  const referer = request.headers.get("referer");
  if (referer) {
    return isMatchingOrigin(referer, authority);
  }
  return true;
}

export function localApi<Args extends unknown[]>(handler: (request: Request, ...args: Args) => Response | Promise<Response>) {
  return async (request: Request, ...args: Args): Promise<Response> => {
    if (!isTrustedSameOriginRequest(request)) {
      return Response.json({ error: "拒绝跨站或未授权主机的请求" }, { status: 403 });
    }
    const isJson = request.headers.get("content-type")?.toLowerCase().includes("application/json");
    if (isJson && Number(request.headers.get("content-length")) > MAX_JSON_BYTES) {
      return Response.json({ error: "请求内容超过大小限制" }, { status: 413 });
    }
    const response = await handler(request, ...args);
    response.headers.set("Cross-Origin-Resource-Policy", "same-origin");
    if (!response.headers.has("Cache-Control")) response.headers.set("Cache-Control", "no-store");
    return response;
  };
}

const MAX_JSON_BYTES = 2 * 1024 * 1024;

export async function readApiJson(request: Request): Promise<unknown> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_JSON_BYTES) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
