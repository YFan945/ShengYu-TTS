import { localApi, readApiJson } from "@/lib/request-security";
import { and, inArray, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { zip } from "fflate";
import { z } from "zod";
import { db } from "@/lib/db";
import { generations } from "@/lib/db/schema";
import { toGenerationDto } from "@/lib/generation-store";
import { buildReadableAudioFilename } from "@/lib/audio-filename";
import { readDataFile } from "@/lib/storage";

export const runtime = "nodejs";

const exportSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, "请先选择要导出的记录").max(100, "一次最多批量导出 100 条音频"),
});

export const POST = localApi(async function POST(request: Request) {
  const parsed = exportSchema.safeParse(await readApiJson(request));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "导出参数无效" }, { status: 400 });
  }

  const ids = [...new Set(parsed.data.ids)].slice(0, 100);
  const fetchedRows = await db
    .select()
    .from(generations)
    .where(and(inArray(generations.id, ids), isNull(generations.deletedAt)));
  const orderMap = new Map(ids.map((id, idx) => [id, idx]));
  const rows = [...fetchedRows].sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0));
  const entries: Record<string, Uint8Array> = {};
  const usedNames = new Set<string>();
  let index = 0;
  let totalBytes = 0;

  for (const row of rows) {
    if (row.status !== "completed" || !row.audioPath) continue;
    try {
      const bytes = await readDataFile(row.audioPath);
      totalBytes += bytes.byteLength;
      if (totalBytes > 160 * 1024 * 1024) return NextResponse.json({ error: "所选音频超过 160 MB，请分批导出" }, { status: 413 });
      const dto = toGenerationDto(row);
      const ext = row.audioPath.endsWith(".mp3") ? "mp3" : "wav";
      const base = buildReadableAudioFilename({
        voiceName: dto.voiceSnapshot?.name,
        text: dto.input.text,
        createdAt: dto.createdAt,
        format: ext,
        fallbackId: row.id,
      });
      index += 1;
      let candidate = `${String(index).padStart(2, "0")}-${base}`;
      let suffix = 2;
      while (usedNames.has(candidate)) {
        candidate = `${String(index).padStart(2, "0")}-${base.replace(/\.[^.]+$/, "")}-${suffix}.${ext}`;
        suffix += 1;
      }
      usedNames.add(candidate);
      entries[candidate] = new Uint8Array(bytes);
    } catch {
      // 跳过磁盘缺失的单个音频文件
    }
  }

  if (!Object.keys(entries).length) {
    return NextResponse.json({ error: "所选记录中没有可导出的已完成音频文件" }, { status: 400 });
  }

  const archive = await new Promise<Uint8Array>((resolve, reject) => {
    zip(entries, { level: 1 }, (error, data) => (error ? reject(new Error("批量打包失败")) : resolve(data)));
  });
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(new Blob([archive as Uint8Array<ArrayBuffer>]), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="shengyu-audio-export-${stamp}.zip"`,
      "Cache-Control": "no-store",
    },
  });
});
