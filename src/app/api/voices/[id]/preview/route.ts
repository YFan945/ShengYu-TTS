import { localApi } from "@/lib/request-security";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { voiceAssets } from "@/lib/db/schema";
import { generateSpeech } from "@/lib/mimo";
import { generationQueue } from "@/lib/queue";
import { pcm16ToWav, saveVoicePreview } from "@/lib/storage";
import { resolveCloneVoice } from "@/lib/clone-voice";
import { getVoice, resolveSynthesisRequest } from "@/lib/voice-store";
import { dataFileExists } from "@/lib/storage";

export const runtime = "nodejs";

export const POST = localApi(async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const voice = await getVoice(id);
  if (!voice) return NextResponse.json({ error: "音色不存在" }, { status: 404 });
  if (voice.previewAudioPath) {
    // 缓存文件可能已被清理工具删除，丢失时自动重建而不是返回失效地址。
    if (await dataFileExists(voice.previewAudioPath)) return NextResponse.json({ audioUrl: `/api/voices/${id}/preview/audio`, cached: true });
    await db.update(voiceAssets).set({ previewAudioPath: null, updatedAt: Date.now() }).where(eq(voiceAssets.id, id));
  }
  const synthesis = resolveSynthesisRequest({ voiceAssetId: id, text: voice.previewText || "你好，这里是声屿。", direction: "自然、亲切，用适合展示音色特征的节奏", format: "wav" }, voice);
  const release = await generationQueue.acquire(120_000, request.signal);
  try {
    const clone = synthesis.mode === "clone" ? await resolveCloneVoice(synthesis.voiceAssetId) : undefined;
    const result = await generateSpeech(synthesis, clone, request.signal);
    const bytes = synthesis.format === "pcm16" ? pcm16ToWav(result.bytes) : result.bytes;
    const path = await saveVoicePreview(id, bytes);
    await db.update(voiceAssets).set({ previewAudioPath: path, updatedAt: Date.now() }).where(eq(voiceAssets.id, id));
    return NextResponse.json({ audioUrl: `/api/voices/${id}/preview/audio`, cached: false });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "生成试听失败" }, { status: 500 }); }
  finally { release(); }
});
