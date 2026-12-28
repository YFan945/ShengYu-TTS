import { localApi } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { getVoice } from "@/lib/voice-store";
import { serveDataAudio } from "@/lib/audio-response";

export const runtime = "nodejs";

export const GET = localApi(async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const voice = await getVoice((await params).id);
  if (!voice?.previewAudioPath) return NextResponse.json({ error: "试听音频尚未生成" }, { status: 404 });
  return serveDataAudio(request, voice.previewAudioPath, {
    contentType: "audio/wav",
    cacheControl: "private, max-age=3600",
    notFoundMessage: "试听缓存已缺失，请重新生成试听",
  });
});
