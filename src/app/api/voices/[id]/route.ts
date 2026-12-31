import { localApi, readApiJson } from "@/lib/request-security";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { consentRecords, generations, projects, voiceAssets } from "@/lib/db/schema";
import { deleteDataFile } from "@/lib/storage";

export const runtime = "nodejs";

const patchSchema = z.object({
  favorite: z.boolean().optional(),
  name: z.string().optional(),
  description: z.string().optional(),
  tags: z.array(z.string().trim().min(1).max(20)).max(8).optional(),
});

export const PATCH = localApi(async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const parsed = patchSchema.safeParse(await readApiJson(request));
  if (!parsed.success) return NextResponse.json({ error: "更新参数无效" }, { status: 400 });
  const body = parsed.data;
  const current = (await db.select().from(voiceAssets).where(eq(voiceAssets.id, id)).limit(1))[0];
  if (!current) return NextResponse.json({ error: "音色不存在" }, { status: 404 });
  const values: { favorite?: boolean; name?: string; description?: string; tagsJson?: string; previewAudioPath?: string | null; updatedAt?: number } = {};
  let stalePreviewPath: string | null = null;
  if (typeof body.favorite === "boolean") values.favorite = body.favorite;
  if (typeof body.name === "string" && body.name.trim() && !current.protected) values.name = body.name.trim().slice(0, 80);
  if (Array.isArray(body.tags) && !current.protected) {
    const cleanedTags = Array.from(new Set(body.tags.map((t) => t.trim()).filter(Boolean))).slice(0, 8);
    values.tagsJson = JSON.stringify(cleanedTags);
  }
  if (typeof body.description === "string" && !current.protected) {
    const maxLen = current.kind === "design" ? 4000 : 800;
    const nextDescription = body.description.trim().slice(0, maxLen);
    if (current.kind === "design" && !nextDescription) {
      return NextResponse.json({ error: "设计音色描述不能为空" }, { status: 400 });
    }
    values.description = nextDescription;
    // 设计音色修改描述后，旧的固定试听缓存已不再匹配，需立即失效并清理。
    if (current.kind === "design" && nextDescription !== current.description && current.previewAudioPath) {
      values.previewAudioPath = null;
      stalePreviewPath = current.previewAudioPath;
    }
  }
  if (!Object.keys(values).length) return NextResponse.json({ error: "没有可更新的字段" }, { status: 400 });
  values.updatedAt = Date.now();
  await db.update(voiceAssets).set(values).where(eq(voiceAssets.id, id));
  if (stalePreviewPath) await deleteDataFile(stalePreviewPath).catch(() => undefined);
  return NextResponse.json({ ok: true });
});

export const DELETE = localApi(async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const asset = (await db.select().from(voiceAssets).where(eq(voiceAssets.id, id)).limit(1))[0];
  if (!asset) return NextResponse.json({ error: "音色不存在" }, { status: 404 });
  if (asset.protected) return NextResponse.json({ error: "系统精选音色不能删除" }, { status: 403 });
  const force = new URL(request.url).searchParams.get("force") === "true";
  const linked = await db.select({ id: generations.id }).from(generations).where(and(eq(generations.voiceAssetId, id), eq(generations.status, "completed"))).limit(1);
  if (linked.length && !force) return NextResponse.json({ error: "该音色仍有关联作品，确认后可强制删除样本。", requiresConfirmation: true }, { status: 409 });
  db.transaction((tx) => {
    tx.update(projects).set({ voiceAssetId: null }).where(eq(projects.voiceAssetId, id)).run();
    tx.delete(consentRecords).where(eq(consentRecords.voiceAssetId, id)).run();
    tx.delete(voiceAssets).where(eq(voiceAssets.id, id)).run();
  });
  await Promise.allSettled([deleteDataFile(asset.samplePath), deleteDataFile(asset.previewAudioPath)]);
  return new NextResponse(null, { status: 204 });
});
