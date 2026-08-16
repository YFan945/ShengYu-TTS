import { inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { generations } from "@/lib/db/schema";
import { deleteDataFile } from "@/lib/storage";
import { trashPurgeAt } from "@/lib/workspace-rules";

export const runtime = "nodejs";

const bulkSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, "请选择要处理的记录").max(100, "一次最多处理 100 条记录"),
  action: z.enum(["trash", "restore", "purge"]),
});

export async function POST(request: Request) {
  const parsed = bulkSchema.safeParse(await request.json().catch(() => null));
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
