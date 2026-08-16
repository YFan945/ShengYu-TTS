import { inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { generations } from "@/lib/db/schema";
import { bulkActionSchema } from "@/lib/types";
import { deleteDataFile } from "@/lib/storage";
import { trashPurgeAt } from "@/lib/workspace-rules";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const parsed = bulkActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "批量操作参数无效" }, { status: 400 });
  const ids = [...new Set(parsed.data.ids)].slice(0, 100);
  if (parsed.data.action === "trash") {
    const deletedAt = Date.now();
    await db.update(generations).set({ deletedAt, purgeAt: trashPurgeAt(deletedAt) }).where(inArray(generations.id, ids));
  } else if (parsed.data.action === "restore") {
    await db.update(generations).set({ deletedAt: null, purgeAt: null }).where(inArray(generations.id, ids));
  } else {
    const rows = await db.select().from(generations).where(inArray(generations.id, ids));
    await Promise.all(rows.map((row) => deleteDataFile(row.audioPath)));
    await db.delete(generations).where(inArray(generations.id, ids));
  }
  return NextResponse.json({ ok: true, count: ids.length });
}
