import { localApi, readApiJson } from "@/lib/request-security";
import { and, eq, inArray, isNotNull, notInArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { generations, voiceAssets } from "@/lib/db/schema";
import { cleanupActionSchema } from "@/lib/types";
import { deleteDataFile } from "@/lib/storage";
import { removeGenerationFiles } from "@/lib/generation-store";
import { purgeExpired } from "@/lib/workspace";
export const runtime = "nodejs";

export const POST = localApi(async function POST(request: Request) {
  const parsed = cleanupActionSchema.safeParse(await readApiJson(request));
  if (!parsed.success) return NextResponse.json({ error: "未知清理操作" }, { status: 400 });
  const { action } = parsed.data;
  if (action === "expired") return NextResponse.json({ ok: true, count: await purgeExpired() });
  if (action === "trash") {
    const result = await removeGenerationFiles(and(isNotNull(generations.deletedAt), notInArray(generations.status, ["running", "queued"]))!);
    return NextResponse.json({ ok: result.failures === 0, ...result });
  }
  if (action === "previews") {
    const rows = await db.select({ id: voiceAssets.id, previewAudioPath: voiceAssets.previewAudioPath }).from(voiceAssets).where(isNotNull(voiceAssets.previewAudioPath));
    if (rows.length) {
      const results = await Promise.allSettled(rows.map((r) => deleteDataFile(r.previewAudioPath)));
      const clearedIds = rows.filter((_, index) => results[index]?.status === "fulfilled").map((r) => r.id);
      const failures = rows.length - clearedIds.length;
      if (clearedIds.length) {
        await db.update(voiceAssets).set({ previewAudioPath: null }).where(inArray(voiceAssets.id, clearedIds));
      }
      return NextResponse.json({ ok: failures === 0, count: clearedIds.length, failures });
    }
    return NextResponse.json({ ok: true, count: 0, failures: 0 });
  }
  if (action === "failed") {
    const result = await removeGenerationFiles(eq(generations.status, "failed"));
    return NextResponse.json({ ok: result.failures === 0, ...result });
  }
  return NextResponse.json({ error: "未知清理操作" }, { status: 400 });
});
