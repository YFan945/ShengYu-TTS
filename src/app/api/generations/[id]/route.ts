import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { generations } from "@/lib/db/schema";
import { getGeneration, toGenerationDto } from "@/lib/generation-store";
import { deleteDataFile } from "@/lib/storage";
import { trashPurgeAt } from "@/lib/workspace-rules";

export const runtime = "nodejs";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await getGeneration(id);
  return row ? NextResponse.json(toGenerationDto(row)) : NextResponse.json({ error: "记录不存在" }, { status: 404 });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await getGeneration(id);
  if (!row) return NextResponse.json({ error: "记录不存在" }, { status: 404 });
  const permanent = new URL(request.url).searchParams.get("permanent") === "true";
  if (permanent) {
    await deleteDataFile(row.audioPath);
    await db.delete(generations).where(eq(generations.id, id));
  } else {
    const deletedAt = Date.now();
    await db.update(generations).set({ deletedAt, purgeAt: trashPurgeAt(deletedAt) }).where(eq(generations.id, id));
  }
  return new NextResponse(null, { status: 204 });
}
