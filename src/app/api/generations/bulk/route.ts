import { inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { generations } from "@/lib/db/schema";
import { deleteDataFile } from "@/lib/storage";
import { trashPurgeAt } from "@/lib/workspace-rules";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = await request.json() as { ids?: string[]; action?: "trash" | "restore" | "purge" };
  const ids = [...new Set((body.ids || []).filter(Boolean))].slice(0, 100);
  if (!ids.length || !body.action) return NextResponse.json({ error: "请选择要处理的记录" }, { status: 400 });
  if (body.action === "trash") {
    const deletedAt = Date.now();
    await db.update(generations).set({ deletedAt, purgeAt: trashPurgeAt(deletedAt) }).where(inArray(generations.id, ids));
  } else if (body.action === "restore") {
    await db.update(generations).set({ deletedAt: null, purgeAt: null }).where(inArray(generations.id, ids));
  } else {
    const rows = await db.select().from(generations).where(inArray(generations.id, ids));
    await Promise.all(rows.map((row) => deleteDataFile(row.audioPath)));
    await db.delete(generations).where(inArray(generations.id, ids));
  }
  return NextResponse.json({ ok: true, count: ids.length });
}
