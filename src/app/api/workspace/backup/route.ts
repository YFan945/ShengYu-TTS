import { localApi } from "@/lib/request-security";
import { createBackup } from "@/lib/workspace";
export const runtime = "nodejs";
export const GET = localApi(async function GET() {
  let bytes: Uint8Array;
  try { bytes = await createBackup(); }
  catch (error) {
    const message = error instanceof Error ? error.message : "";
    return Response.json({ error: message.startsWith("工作区") ? message : "无法打包工作区备份" }, { status: 400 });
  }
  return new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="shengyu-backup-${new Date().toISOString().slice(0, 10)}.zip"` } });
});
