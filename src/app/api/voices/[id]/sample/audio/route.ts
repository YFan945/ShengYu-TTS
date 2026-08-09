import { NextResponse } from "next/server";
import { getVoice } from "@/lib/voice-store";
import { readDataFile } from "@/lib/storage";
export const runtime = "nodejs";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const voice = await getVoice((await params).id);
  if (!voice?.samplePath || voice.kind !== "clone") return NextResponse.json({ error: "音色样本不存在" }, { status: 404 });
  const bytes = await readDataFile(voice.samplePath);
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": voice.mimeType || "audio/wav", "Cache-Control": "private, max-age=3600" } });
}
