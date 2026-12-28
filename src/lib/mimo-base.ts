export const DEFAULT_MIMO_BASE = "https://api.xiaomimimo.com/v1";

export function normalizeMimoBase(input: string, allowLocalHttp = false): string {
  const url = new URL(input.trim());
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== "https:" && !(allowLocalHttp && local && url.protocol === "http:"))) {
    throw new Error("MiMo Base URL 必须为不含凭据、查询参数或片段的 HTTPS 地址。");
  }
  return url.origin + url.pathname.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
}
