import { localApi, readApiJson } from "@/lib/request-security";
import { and, inArray, isNotNull, isNull, notInArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { generations } from "@/lib/db/schema";
import { bulkActionSchema } from "@/lib/types";
import { removeGenerationFiles } from "@/lib/generation-store";
import { trashPurgeAt } from "@/lib/workspace-rules";

export const runtime = "nodejs";

export const POST = localApi(async function POST(request: Request) {
  const parsed = bulkActionSchema.safeParse(await readApiJson(request));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "批量操作参数无效" }, { status: 400 });
  const ids = [...new Set(parsed.data.ids)].slice(0, 100);
  const selected = inArray(generations.id, ids);
  if (parsed.data.action === "trash") {
    const deletedAt = Date.now();
    const result = await db.update(generations).set({ deletedAt, purgeAt: trashPurgeAt(deletedAt) })
      .where(and(selected, isNull(generations.deletedAt), notInArray(generations.status, ["running", "queued"])));
    return NextResponse.json({ ok: true, count: result.changes });
  }
  if (parsed.data.action === "restore") {
    const result = await db.update(generations).set({ deletedAt: null, purgeAt: null }).where(and(selected, isNotNull(generations.deletedAt)));
    return NextResponse.json({ ok: true, count: result.changes });
  }
  const result = await removeGenerationFiles(and(selected, isNotNull(generations.deletedAt), notInArray(generations.status, ["running", "queued"]))!);
  return NextResponse.json({ ok: result.failures === 0, ...result });
});
