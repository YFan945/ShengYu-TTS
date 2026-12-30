import { NextResponse, type NextRequest } from "next/server";
import { hasValidDesktopToken } from "@/lib/request-security";

export function proxy(request: NextRequest) {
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
