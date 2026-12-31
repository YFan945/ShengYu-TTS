import { localApi } from "@/lib/request-security";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { voiceAssets } from "@/lib/db/schema";
import { MimoApiError, generateSpeech } from "@/lib/mimo";
import { QueueCancelledError, QueueTimeoutError, generationQueue } from "@/lib/queue";
import { dataFileExists, deleteDataFile, pcm16ToWav, saveVoicePreview } from "@/lib/storage";
import { resolveCloneVoice } from "@/lib/clone-voice";
import { getVoice, resolveSynthesisRequest } from "@/lib/voice-store";

export const runtime = "nodejs";

export const POST = localApi(async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const voice = await getVoice(id);
  if (!voice) return NextResponse.json({ error: "音色不存在" }, { status: 404 });
  let expectedUpdatedAt = voice.updatedAt;
  if (voice.previewAudioPath) {
    // 缓存文件可能已被清理工具删除，丢失时自动重建而不是返回失效地址。
    if (await dataFileExists(voice.previewAudioPath)) {
      return NextResponse.json({ audioUrl: `/api/voices/${id}/preview/audio?v=${voice.updatedAt}`, cached: true });
    }
    const clearedAt = Date.now();
    await db.update(voiceAssets).set({ previewAudioPath: null, updatedAt: clearedAt }).where(eq(voiceAssets.id, id));
    expectedUpdatedAt = clearedAt;
  }
  const synthesis = resolveSynthesisRequest({ voiceAssetId: id, text: voice.previewText || "你好，这里是声屿。", direction: "自然、亲切，用适合展示音色特征的节奏", format: "wav" }, voice);
  let release: (() => void) | null = null;
  try {
    release = await generationQueue.acquire(120_000, request.signal);
    const clone = synthesis.mode === "clone" ? await resolveCloneVoice(synthesis.voiceAssetId) : undefined;
    const result = await generateSpeech(synthesis, clone, request.signal);
    const bytes = synthesis.format === "pcm16" ? pcm16ToWav(result.bytes) : result.bytes;
    const path = await saveVoicePreview(id, bytes);
    const updatedAt = Date.now();
    const updated = db.update(voiceAssets)
      .set({ previewAudioPath: path, updatedAt })
      .where(and(eq(voiceAssets.id, id), eq(voiceAssets.updatedAt, expectedUpdatedAt)))
      .run();
    if (updated.changes === 0) {
      await deleteDataFile(path).catch(() => undefined);
      return NextResponse.json({ error: "音色在试听生成期间已变更或删除，请重试" }, { status: 409 });
    }
    return NextResponse.json({ audioUrl: `/api/voices/${id}/preview/audio?v=${updatedAt}`, cached: false });
  } catch (error) {
    if (error instanceof QueueTimeoutError) return NextResponse.json({ error: error.message }, { status: 503 });
    if (error instanceof QueueCancelledError) return NextResponse.json({ error: error.message }, { status: 409 });
    const status = error instanceof MimoApiError && error.status >= 400 && error.status < 600 ? error.status : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : "生成试听失败" }, { status });
  } finally {
    release?.();
  }
});
