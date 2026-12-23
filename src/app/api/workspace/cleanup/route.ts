import { eq, inArray, isNotNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { generations, voiceAssets } from "@/lib/db/schema";
import { cleanupActionSchema } from "@/lib/types";
import { deleteDataFile } from "@/lib/storage";
import { purgeExpired } from "@/lib/workspace";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const parsed = cleanupActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "未知清理操作" }, { status: 400 });
  const { action } = parsed.data;
  if (action === "expired") return NextResponse.json({ ok: true, count: await purgeExpired() });
  if (action === "trash") {
    const rows = await db.select({ id: generations.id, audioPath: generations.audioPath }).from(generations).where(isNotNull(generations.deletedAt));
    if (rows.length) {
      await Promise.all(rows.map((r) => deleteDataFile(r.audioPath)));
      await db.delete(generations).where(inArray(generations.id, rows.map((r) => r.id)));
    }
    return NextResponse.json({ ok: true, count: rows.length });
  }
  if (action === "previews") {
    const rows = await db.select({ id: voiceAssets.id, previewAudioPath: voiceAssets.previewAudioPath }).from(voiceAssets).where(isNotNull(voiceAssets.previewAudioPath));
    if (rows.length) {
      await Promise.all(rows.map((r) => deleteDataFile(r.previewAudioPath)));
      await db.update(voiceAssets).set({ previewAudioPath: null }).where(inArray(voiceAssets.id, rows.map((r) => r.id)));
    }
    return NextResponse.json({ ok: true, count: rows.length });
  }
  if (action === "failed") {
    const rows = await db.select({ id: generations.id, audioPath: generations.audioPath }).from(generations).where(eq(generations.status, "failed"));
    if (rows.length) {
      await Promise.all(rows.map((r) => deleteDataFile(r.audioPath)));
      await db.delete(generations).where(inArray(generations.id, rows.map((r) => r.id)));
    }
    return NextResponse.json({ ok: true, count: rows.length });
  }
  return NextResponse.json({ error: "未知清理操作" }, { status: 400 });
}
