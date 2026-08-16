import { NextResponse } from "next/server";
import { restoreBackup } from "@/lib/workspace";
export const runtime = "nodejs";

const MAX_RESTORE_BYTES = 500 * 1024 * 1024;

export async function POST(request: Request) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_RESTORE_BYTES) return NextResponse.json({ error: "备份文件不能超过 500 MB" }, { status: 413 });
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "请求格式无效，请重新上传备份文件" }, { status: 400 });
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "请选择备份 ZIP" }, { status: 400 });
  if (file.size > MAX_RESTORE_BYTES) return NextResponse.json({ error: "备份文件不能超过 500 MB" }, { status: 413 });
  try { return NextResponse.json({ ok: true, restored: await restoreBackup(new Uint8Array(await file.arrayBuffer())) }); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "恢复失败" }, { status: 400 }); }
}
