export const DEFAULT_MIMO_BASE = "https://api.xiaomimimo.com/v1";

function isBlockedIpv4(a: number, b: number, c = 0): boolean {
  return (
    a === 0 || // 0.0.0.0/8
    a === 10 || // 10.0.0.0/8 RFC 1918
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 CGNAT & Alibaba metadata
    a === 127 || // 127.0.0.0/8 loopback
    (a === 169 && b === 254) || // 169.254.0.0/16 link-local & AWS/GCP/Azure metadata
    (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 RFC 1918
    (a === 192 && b === 0 && (c === 0 || c === 2)) || // 192.0.0.0/24 IETF, 192.0.2.0/24 TEST-NET-1
    (a === 192 && b === 168) || // 192.168.0.0/16 RFC 1918
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 benchmarking
    (a === 198 && b === 51 && c === 100) || // 198.51.100.0/24 TEST-NET-2
    (a === 203 && b === 0 && c === 113) || // 203.0.113.0/24 TEST-NET-3
    a >= 224 // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved
  );
}

function parseIpv4(host: string): [number, number, number, number] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return null;
  const parts = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
  if (parts.some((n) => n < 0 || n > 255)) return null;
  return parts as [number, number, number, number];
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const host = rawIp.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const v4 = parseIpv4(host);
  if (v4) return isBlockedIpv4(v4[0], v4[1], v4[2]);

  if (host === "::" || host === "::1") return true;
  if (/^f[cd][0-9a-f]{2}:/.test(host)) return true; // fc00::/7 ULA
  if (/^fe[89ab][0-9a-f]:/.test(host)) return true; // fe80::/10 link-local
  if (/^ff[0-9a-f]{2}:/.test(host)) return true; // ff00::/8 multicast
  if (/^64:ff9b(?::1)?:/.test(host)) return true; // 64:ff9b::/96 & 64:ff9b:1::/48 NAT64
  if (/^100::/.test(host)) return true; // 100::/64 discard-only
  if (/^2001:db8:/.test(host)) return true; // 2001:db8::/32 documentation
  if (/^2002:/.test(host)) return true; // 2002::/16 6to4 (may embed private IPv4)

  // IPv4-mapped (::ffff:a.b.c.d or ::ffff:xxxx:xxxx) and IPv4-compatible (::a.b.c.d or ::xxxx:xxxx)
  const mappedDotted = /^::(?:ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(host);
  if (mappedDotted) {
    const mappedV4 = parseIpv4(mappedDotted[1]);
    return mappedV4 ? isBlockedIpv4(mappedV4[0], mappedV4[1], mappedV4[2]) : true;
  }
  const mappedHex = /^::(?:ffff:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    const a = (hi >>> 8) & 0xff;
    const b = hi & 0xff;
    const c = (lo >>> 8) & 0xff;
    return isBlockedIpv4(a, b, c);
  }
  return false;
}

function isBlockedPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (
    host === "localhost" ||
    /^(?:.+\.)?localhost\.?$/i.test(host) ||
    host === "metadata.google.internal" ||
    host === "metadata.goog" ||
    host === "metadata.azure.internal"
  ) {
    return true;
  }
  return isBlockedIpAddress(host);
}

export function normalizeMimoBase(input: string, allowLocalHttp = false): string {
  const trimmed = input.trim();
  if (/[\r\n\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error("API Base URL 包含非法控制字符。");
  }
  const url = new URL(trimmed);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname.toLowerCase());
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== "https:" && !(allowLocalHttp && local && url.protocol === "http:"))) {
    throw new Error("API Base URL 必须为不含凭据、查询参数或片段的 HTTPS 地址。");
  }
  if (!allowLocalHttp && isBlockedPrivateHost(url.hostname)) {
    throw new Error("API Base URL 不能指向本机回环、私有内网或链路本地地址。");
  }
  return url.origin + url.pathname.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
}
