import { localApi, readApiJson } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createGeneration, getGeneration, toGenerationDto, updateGeneration } from "@/lib/generation-store";
import { readDataFile, saveGeneratedAudio, wavDurationMs } from "@/lib/storage";
import { MAX_MERGED_AUDIO_BYTES, mixWavSegments } from "@/lib/wav-merge";
import { encodeWavAsMp3 } from "@/lib/mp3-encode";
import { decodeMp3ToWav } from "@/lib/mp3-decode";
import { buildSrt } from "@/lib/subtitles";
import { buildContentDisposition, sanitizeFilenameSegment } from "@/lib/audio-filename";

export const runtime = "nodejs";

const mergeSchema = z.object({
  projectId: z.string().min(1).optional(),
  title: z.string().trim().max(120).optional(),
  format: z.enum(["wav", "mp3", "srt"]).default("wav"),
  segments: z.array(z.object({
    generationId: z.string().min(1),
    text: z.string().trim().max(16000).optional(),
    pauseMs: z.number().int().min(0).max(5000).default(300),
  })).min(2, "至少需要 2 段已完成的音频才能拼接").max(100, "单次最多拼接 100 段音频"),
});

export const POST = localApi(async function POST(request: Request) {
  const parsed = mergeSchema.safeParse(await readApiJson(request));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "拼接参数无效" }, { status: 400 });
  }

  const startedAt = Date.now();
  const format = parsed.data.format;
  const items: Array<{ bytes: Buffer; pauseMs: number }> = [];
  const texts: string[] = [];
  const voiceNames = new Set<string>();
  let totalBytes = 0;

  for (let i = 0; i < parsed.data.segments.length; i += 1) {
    const seg = parsed.data.segments[i];
    const row = await getGeneration(seg.generationId);
    if (!row || row.status !== "completed" || !row.audioPath || (parsed.data.projectId && row.projectId !== parsed.data.projectId)) {
      return NextResponse.json({ error: `第 ${i + 1} 段尚未完成生成或音频已缺失` }, { status: 400 });
    }
    const dto = toGenerationDto(row);
    const rawBytes = await readDataFile(row.audioPath).catch(() => null);
    if (!rawBytes) return NextResponse.json({ error: "第 " + (i + 1) + " 段音频文件已缺失，请重新生成该段" }, { status: 400 });
    let bytes = rawBytes;
    if (row.audioPath.toLowerCase().endsWith(".mp3")) {
      try {
        bytes = await decodeMp3ToWav(rawBytes);
      } catch (error) {
        return NextResponse.json(
          { error: `第 ${i + 1} 段 MP3 解码失败：${error instanceof Error ? error.message : "音频格式异常"}` },
          { status: 400 },
        );
      }
    }
    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_MERGED_AUDIO_BYTES) return NextResponse.json({ error: "所选音频超过 160 MB，请分批导出" }, { status: 413 });
    items.push({ bytes, pauseMs: seg.pauseMs });
    texts.push(seg.text || dto.input.text);
    if (dto.voiceSnapshot?.name) voiceNames.add(dto.voiceSnapshot.name);
  }

  let createdId: string | null = null;
  try {
    const { wav, timeline } = mixWavSegments(items, 24000);
    if (format === "srt") {
      const filename = (sanitizeFilenameSegment(parsed.data.title || "", 100) || "声屿字幕") + ".srt";
      return new Response(buildSrt(timeline.map((cue, index) => ({ ...cue, text: texts[index] }))), {
        headers: {
          "Content-Type": "application/x-subrip; charset=utf-8",
          "Content-Disposition": buildContentDisposition(filename, true),
        },
      });
    }
    const merged = format === "mp3" ? encodeWavAsMp3(wav) : wav;
    const id = crypto.randomUUID();
    const combinedText = texts.filter(Boolean).join("\n\n").trim().slice(0, 16000) || "多段拼接音频";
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
        format,
      },
      "mimo-v2.5-tts-merge",
      format,
      undefined,
      {
        id: "merged",
        name: snapshotName,
        kind: "preset",
        origin: "user",
        description: `由 ${items.length} 段独立合成音频拼接而成`,
      },
    );
    createdId = id;

    const audioPath = await saveGeneratedAudio(id, merged, format);
    await updateGeneration(id, {
      status: "completed",
      audioPath,
      durationMs: wavDurationMs(wav),
      elapsedMs: Date.now() - startedAt,
    });
    const saved = await getGeneration(id);
    return NextResponse.json(saved ? toGenerationDto(saved) : { id, status: "completed", audioUrl: `/api/generations/${id}/audio` }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "音频拼接失败";
    if (createdId) {
      await updateGeneration(createdId, { status: "failed", error: message, elapsedMs: Date.now() - startedAt }).catch(() => undefined);
    }
    return NextResponse.json({ error: message }, { status: 400 });
  }
});
