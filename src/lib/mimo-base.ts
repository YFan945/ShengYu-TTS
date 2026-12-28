export const DEFAULT_MIMO_BASE = "https://api.xiaomimimo.com/v1";

function isBlockedPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.startsWith("127.") ||
    host.startsWith("169.254.") ||
    host.startsWith("fe80:")
  );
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
    throw new Error("API Base URL 不能指向本机回环或链路本地地址。");
  }
  return url.origin + url.pathname.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
}
