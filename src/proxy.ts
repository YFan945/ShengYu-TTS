import { NextResponse, type NextRequest } from "next/server";
import { hasValidDesktopToken } from "@/lib/request-security";

export function proxy(request: NextRequest) {
  // 允许桌面端启动探活通过 ?nonce= 挑战-应答验证子进程身份，无需向未验证端口发送明文 Token。
  if (
    request.method === "GET" &&
    request.nextUrl.pathname === "/api/health/local" &&
    /^[0-9a-f]{16,64}$/i.test(request.nextUrl.searchParams.get("nonce") || "")
  ) {
    return NextResponse.next();
  }
  if (!hasValidDesktopToken(request)) {
    return new NextResponse("Forbidden: 仅允许通过声屿桌面应用访问此本地服务。", {
      status: 403,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }
  return NextResponse.next();
}
