import { createHmac } from "node:crypto";
import { hasValidDesktopToken, isTrustedSameOriginRequest } from "@/lib/request-security";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  if (!isTrustedSameOriginRequest(request)) {
    return NextResponse.json({ error: "拒绝跨站或未授权主机的请求" }, { status: 403 });
  }
  const token = process.env.SHENGYU_DESKTOP_TOKEN?.trim();
  const nonce = new URL(request.url).searchParams.get("nonce") || "";
  const headers = { "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin" };
  if (token) {
    if (/^[0-9a-f]{16,64}$/i.test(nonce)) {
      const proof = createHmac("sha256", token).update(nonce).digest("hex");
      return NextResponse.json({ app: "shengyu", ready: true, proof }, { headers });
    }
    if (!hasValidDesktopToken(request)) {
      return NextResponse.json({ error: "仅允许通过声屿桌面应用访问本地服务" }, { status: 403, headers });
    }
  }
  return NextResponse.json({ app: "shengyu", ready: true }, { headers });
}

