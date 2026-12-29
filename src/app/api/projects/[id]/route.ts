import { localApi, readApiJson } from "@/lib/request-security";
import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { generations, projects } from "@/lib/db/schema";

export const runtime = "nodejs";

const patchSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  script: z.string().max(16000).optional(),
  defaultMode: z.enum(["preset", "design", "clone"]).optional(),
  voiceAssetId: z.string().min(1).nullable().optional(),
  direction: z.string().max(4000).optional(),
  segmentsJson: z.string().max(200_000).nullable().optional(),
});

export const PATCH = localApi(async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const parsed = patchSchema.safeParse(await readApiJson(request));
  if (!parsed.success) return NextResponse.json({ error: "草稿内容无效" }, { status: 400 });
  const updated = await db.update(projects).set({ ...parsed.data, updatedAt: Date.now() }).where(eq(projects.id, id));
  if (!updated.changes) return NextResponse.json({ error: "项目已不存在，草稿未保存" }, { status: 404 });
  return NextResponse.json({ ok: true });
});

export const DELETE = localApi(async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = db.transaction((tx) => {
    const existing = tx.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).get();
    if (!existing) return 404;
    const count = tx.select({ total: sql<number>`count(*)` }).from(projects).get();
    if (Number(count?.total || 0) <= 1) return 409;
    tx.update(generations).set({ projectId: null }).where(eq(generations.projectId, id)).run();
    tx.delete(projects).where(eq(projects.id, id)).run();
    return 204;
  }, { behavior: "immediate" });
  if (result !== 204) {
    return NextResponse.json({ error: result === 409 ? "至少需要保留一个项目" : "项目已不存在" }, { status: result });
  }
  return new NextResponse(null, { status: 204 });
});

