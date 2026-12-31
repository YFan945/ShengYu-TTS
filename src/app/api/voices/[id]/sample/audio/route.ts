import { localApi } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { getVoice } from "@/lib/voice-store";
import { serveDataAudio } from "@/lib/audio-response";

export const runtime = "nodejs";

export const GET = localApi(async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const voice = await getVoice((await params).id);
  if (!voice?.samplePath || voice.kind !== "clone") return NextResponse.json({ error: "音色样本不存在" }, { status: 404 });
  const isMp3 = voice.mimeType === "audio/mpeg";
  return serveDataAudio(request, voice.samplePath, {
    contentType: isMp3 ? "audio/mpeg" : "audio/wav",
    contentDisposition: `inline; filename="sample.${isMp3 ? "mp3" : "wav"}"`,
    cacheControl: "private, max-age=3600",
    notFoundMessage: "音色样本文件已缺失",
  });
});
