import { localApi } from "@/lib/request-security";
import { and, eq, isNotNull, notInArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { generations } from "@/lib/db/schema";
import { getGeneration, removeGenerationFiles, toGenerationDto } from "@/lib/generation-store";
import { trashPurgeAt } from "@/lib/workspace-rules";

export const runtime = "nodejs";

export const GET = localApi(async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await getGeneration(id);
  return row ? NextResponse.json(toGenerationDto(row)) : NextResponse.json({ error: "记录不存在" }, { status: 404 });
});

export const DELETE = localApi(async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await getGeneration(id);
  if (!row) return NextResponse.json({ error: "记录不存在" }, { status: 404 });
  const permanent = new URL(request.url).searchParams.get("permanent") === "true";
  if (row.status === "running" || row.status === "queued") return NextResponse.json({ error: "生成任务仍在进行" }, { status: 409 });
  if (permanent) {
    const result = await removeGenerationFiles(and(
      eq(generations.id, id), isNotNull(generations.deletedAt), notInArray(generations.status, ["running", "queued"]),
    )!);
    if (!result.count) return NextResponse.json({ error: result.failures ? "无法删除音频文件，请稍后重试" : "请先将记录移入回收站" }, { status: 409 });
  } else {
    const deletedAt = Date.now();
    await db.update(generations).set({ deletedAt, purgeAt: trashPurgeAt(deletedAt) }).where(eq(generations.id, id));
  }
  return new NextResponse(null, { status: 204 });
});
