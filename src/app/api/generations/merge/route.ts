import { NextResponse } from "next/server";
import { z } from "zod";
import { createGeneration, getGeneration, toGenerationDto, updateGeneration } from "@/lib/generation-store";
import { readDataFile, saveGeneratedAudio, wavDurationMs } from "@/lib/storage";
import { concatWavBuffers } from "@/lib/wav-merge";

export const runtime = "nodejs";

const mergeSchema = z.object({
  projectId: z.string().min(1).optional(),
  title: z.string().trim().max(120).optional(),
  segments: z.array(z.object({
    generationId: z.string().min(1),
    pauseMs: z.number().int().min(0).max(5000).default(300),
  })).min(2, "至少需要 2 段已完成的音频才能拼接").max(100, "单次最多拼接 100 段音频"),
});

export async function POST(request: Request) {
  const parsed = mergeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "拼接参数无效" }, { status: 400 });
  }

  const startedAt = Date.now();
  const items: Array<{ bytes: Buffer; pauseMs: number }> = [];
  const texts: string[] = [];
  const voiceNames = new Set<string>();

  for (let i = 0; i < parsed.data.segments.length; i += 1) {
    const seg = parsed.data.segments[i];
    const row = await getGeneration(seg.generationId);
    if (!row || row.status !== "completed" || !row.audioPath) {
      return NextResponse.json({ error: `第 ${i + 1} 段尚未完成生成或音频已缺失` }, { status: 400 });
    }
    if (row.audioPath.endsWith(".mp3")) {
      return NextResponse.json({ error: `第 ${i + 1} 段为 MP3 格式，多段拼接仅支持 WAV 片段` }, { status: 400 });
    }
    const dto = toGenerationDto(row);
    const bytes = await readDataFile(row.audioPath);
    items.push({ bytes, pauseMs: seg.pauseMs });
    if (dto.input.text) texts.push(dto.input.text);
    if (dto.voiceSnapshot?.name) voiceNames.add(dto.voiceSnapshot.name);
  }

  try {
    const merged = concatWavBuffers(items, 24000);
    const id = crypto.randomUUID();
    const combinedText = texts.join("\n\n").slice(0, 16000) || "多段拼接音频";
    const summaryVoices = [...voiceNames].slice(0, 3).join(" / ");
    const snapshotName = parsed.data.title
      ? `${parsed.data.title} · 拼接`
      : summaryVoices
        ? `多段拼接（${summaryVoices}）`
        : `多段拼接（${items.length} 段）`;

    await createGeneration(
      id,
      {
        mode: "preset",
        projectId: parsed.data.projectId,
        voice: "mimo_default",
        text: combinedText,
        direction: `多段脚本拼接：共 ${items.length} 段`,
        format: "wav",
      },
      "mimo-v2.5-tts-merge",
      "wav",
      undefined,
      {
        id: "merged",
        name: snapshotName,
        kind: "preset",
        origin: "user",
        description: `由 ${items.length} 段独立合成音频拼接而成`,
      },
    );

    const audioPath = await saveGeneratedAudio(id, merged, "wav");
    await updateGeneration(id, {
      status: "completed",
      audioPath,
      durationMs: wavDurationMs(merged),
      elapsedMs: Date.now() - startedAt,
    });
    const saved = await getGeneration(id);
    return NextResponse.json(saved ? toGenerationDto(saved) : { id, status: "completed", audioUrl: `/api/generations/${id}/audio` }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "音频拼接失败" }, { status: 400 });
  }
}
