import { NextResponse } from "next/server";
import { restoreBackup } from "@/lib/workspace";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const form = await request.formData(); const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "请选择备份 ZIP" }, { status: 400 });
  try { return NextResponse.json({ ok: true, restored: await restoreBackup(new Uint8Array(await file.arrayBuffer())) }); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "恢复失败" }, { status: 400 }); }
}
