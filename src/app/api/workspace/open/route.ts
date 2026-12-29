import { localApi } from "@/lib/request-security";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { NextResponse } from "next/server";
import { DATA_ROOT } from "@/lib/storage";
export const runtime = "nodejs";
export const POST = localApi(async function POST() {
  if (process.platform !== "win32") return NextResponse.json({ error: "当前只支持 Windows 文件资源管理器" }, { status: 501 });
  try {
    await mkdir(DATA_ROOT, { recursive: true });
    await new Promise<void>((resolve, reject) => {
      const explorer = spawn("explorer.exe", [DATA_ROOT], { detached: true, stdio: "ignore", windowsHide: false });
      explorer.once("error", reject);
      explorer.once("spawn", () => { explorer.unref(); resolve(); });
    });
  } catch {
    return NextResponse.json({ error: "无法打开 Windows 文件资源管理器" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
});
