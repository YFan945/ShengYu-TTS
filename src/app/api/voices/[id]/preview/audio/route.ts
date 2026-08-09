import { NextResponse } from "next/server";
import { getVoice } from "@/lib/voice-store";
import { readDataFile } from "@/lib/storage";
export const runtime = "nodejs";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const voice = await getVoice((await params).id);
  if (!voice?.previewAudioPath) return NextResponse.json({ error: "试听音频尚未生成" }, { status: 404 });
  const bytes = await readDataFile(voice.previewAudioPath);
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "audio/wav", "Cache-Control": "private, max-age=3600" } });
}
