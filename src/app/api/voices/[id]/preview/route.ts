import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { voiceAssets } from "@/lib/db/schema";
import { generateSpeech } from "@/lib/mimo";
import { generationQueue } from "@/lib/queue";
import { pcm16ToWav, saveVoicePreview } from "@/lib/storage";
import { resolveCloneVoice } from "@/lib/clone-voice";
import { getVoice, resolveSynthesisRequest } from "@/lib/voice-store";

export const runtime = "nodejs";

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const voice = await getVoice(id);
  if (!voice) return NextResponse.json({ error: "音色不存在" }, { status: 404 });
  if (voice.previewAudioPath) return NextResponse.json({ audioUrl: `/api/voices/${id}/preview/audio`, cached: true });
  const request = resolveSynthesisRequest({ voiceAssetId: id, text: voice.previewText || "你好，这里是声屿。", direction: "自然、亲切，用适合展示音色特征的节奏", format: "wav" }, voice);
  const release = await generationQueue.acquire();
  try {
    const clone = request.mode === "clone" ? await resolveCloneVoice(request.voiceAssetId) : undefined;
    const result = await generateSpeech(request, clone);
    const bytes = request.format === "pcm16" ? pcm16ToWav(result.bytes) : result.bytes;
    const path = await saveVoicePreview(id, bytes);
    await db.update(voiceAssets).set({ previewAudioPath: path, updatedAt: Date.now() }).where(eq(voiceAssets.id, id));
    return NextResponse.json({ audioUrl: `/api/voices/${id}/preview/audio`, cached: false });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "生成试听失败" }, { status: 500 }); }
  finally { release(); }
}
