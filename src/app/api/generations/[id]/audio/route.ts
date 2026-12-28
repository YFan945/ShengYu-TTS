import { localApi } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { getGeneration, toGenerationDto } from "@/lib/generation-store";
import { serveDataAudio } from "@/lib/audio-response";
import { buildContentDisposition, buildReadableAudioFilename } from "@/lib/audio-filename";
import { audioContentType } from "@/lib/storage";

export const runtime = "nodejs";

export const GET = localApi(async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await getGeneration(id);
  if (!row?.audioPath) return NextResponse.json({ error: "音频不存在" }, { status: 404 });
  const fileFormat = row.audioPath.endsWith(".mp3") ? "mp3" : "wav";
  const dto = toGenerationDto(row);
  const filename = buildReadableAudioFilename({
    voiceName: dto.voiceSnapshot?.name,
    text: dto.input.text,
    createdAt: dto.createdAt,
    format: fileFormat,
    fallbackId: id,
  });
  const attachment = new URL(request.url).searchParams.get("download") === "1";
  return serveDataAudio(request, row.audioPath, {
    contentType: audioContentType(fileFormat),
    contentDisposition: buildContentDisposition(filename, attachment),
    cacheControl: "private, max-age=31536000, immutable",
    notFoundMessage: "音频文件不存在或已被清理",
  });
});

