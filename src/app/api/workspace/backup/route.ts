import { createBackup } from "@/lib/workspace";
export const runtime = "nodejs";
export async function GET() {
  const bytes = await createBackup();
  return new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]), { headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="shengyu-backup-${new Date().toISOString().slice(0, 10)}.zip"` } });
}
