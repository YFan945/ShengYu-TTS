import { eq, isNotNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { generations, voiceAssets } from "@/lib/db/schema";
import { deleteDataFile } from "@/lib/storage";
import { purgeExpired } from "@/lib/workspace";
export const runtime = "nodejs";

const cleanupSchema = z.object({ action: z.enum(["expired", "trash", "previews", "failed"]) });

export async function POST(request: Request) {
  const parsed = cleanupSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "未知清理操作" }, { status: 400 });
  const { action } = parsed.data;
  if (action === "expired") return NextResponse.json({ ok: true, count: await purgeExpired() });
  if (action === "trash") { const rows = await db.select().from(generations).where(isNotNull(generations.deletedAt)); await Promise.all(rows.map((r) => deleteDataFile(r.audioPath))); for (const row of rows) await db.delete(generations).where(eq(generations.id, row.id)); return NextResponse.json({ ok: true, count: rows.length }); }
  if (action === "previews") { const rows = await db.select().from(voiceAssets); await Promise.all(rows.map((r) => deleteDataFile(r.previewAudioPath))); for (const row of rows) if (row.previewAudioPath) await db.update(voiceAssets).set({ previewAudioPath: null }).where(eq(voiceAssets.id, row.id)); return NextResponse.json({ ok: true }); }
  if (action === "failed") { const rows = await db.select().from(generations).where(eq(generations.status, "failed")); for (const row of rows) await db.delete(generations).where(eq(generations.id, row.id)); return NextResponse.json({ ok: true, count: rows.length }); }
  return NextResponse.json({ error: "未知清理操作" }, { status: 400 });
}
