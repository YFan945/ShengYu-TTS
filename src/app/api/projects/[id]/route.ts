import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { projects } from "@/lib/db/schema";

export const runtime = "nodejs";

const patchSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  script: z.string().max(16000).optional(),
  defaultMode: z.enum(["preset", "design", "clone"]).optional(),
  voiceAssetId: z.string().min(1).nullable().optional(),
  direction: z.string().max(4000).optional(),
  segmentsJson: z.string().max(200_000).nullable().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "草稿内容无效" }, { status: 400 });
  const updated = await db.update(projects).set({ ...parsed.data, updatedAt: Date.now() }).where(eq(projects.id, id));
  if (!updated.changes) return NextResponse.json({ error: "项目已不存在，草稿未保存" }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [countRow] = await db.select({ total: sql<number>`count(*)` }).from(projects);
  if (Number(countRow?.total || 0) <= 1) {
    return NextResponse.json({ error: "至少需要保留一个项目" }, { status: 400 });
  }
  await db.delete(projects).where(eq(projects.id, id));
  return new NextResponse(null, { status: 204 });
}

