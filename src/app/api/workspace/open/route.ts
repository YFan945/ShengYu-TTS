import { spawn } from "node:child_process";
import { NextResponse } from "next/server";
import { DATA_ROOT } from "@/lib/storage";
import { isTrustedSameOriginRequest } from "@/lib/request-security";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!isTrustedSameOriginRequest(request)) return NextResponse.json({ error: "拒绝非同源请求" }, { status: 403 });
  if (process.platform !== "win32") return NextResponse.json({ error: "当前只支持 Windows 文件资源管理器" }, { status: 501 });
  spawn("explorer.exe", [DATA_ROOT], { detached: true, stdio: "ignore", windowsHide: false }).unref();
  return NextResponse.json({ ok: true });
}
