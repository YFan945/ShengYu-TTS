import { localApi, readApiJson } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { synthesisRequestSchema } from "@/lib/types";
import { createGeneration, getGeneration, listGenerations, toGenerationDto, updateGeneration } from "@/lib/generation-store";
import { generateSpeech, MimoApiError, modelForMode } from "@/lib/mimo";
import { generationQueue, QueueTimeoutError, QueueCancelledError } from "@/lib/queue";
import { pcm16ToWav, saveGeneratedAudio, wavDurationMs } from "@/lib/storage";
import { mp3DurationMs } from "@/lib/mp3-decode";
import { resolveCloneVoice } from "@/lib/clone-voice";
import { getVoice, resolveSynthesisRequest, voiceSnapshot } from "@/lib/voice-store";
import { purgeExpired } from "@/lib/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = localApi(async function GET(request: Request) {
  await purgeExpired();
  const params = new URL(request.url).searchParams;
  const limit = Math.min(Math.max(Math.trunc(Number(params.get("limit"))) || 50, 1), 100);
  const offset = Math.min(Math.max(Math.trunc(Number(params.get("offset"))) || 0, 0), Number.MAX_SAFE_INTEGER);
  const { rows, total } = await listGenerations({
    mode: params.get("mode") || undefined,
    status: params.get("status") || undefined,
    projectId: params.get("projectId") || undefined,
    origin: params.get("origin") || undefined,
    from: params.get("from") ? Number(params.get("from")) : undefined,
    to: params.get("to") ? Number(params.get("to")) : undefined,
    query: params.get("query") || undefined,
    trash: params.get("trash") === "true",
    limit,
    offset,
  });
  return NextResponse.json({ items: rows.map(toGenerationDto), total, limit, offset });
});

export const POST = localApi(async function POST(request: Request) {
  const parsed = synthesisRequestSchema.safeParse(await readApiJson(request));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "生成参数无效" }, { status: 400 });
  const voice = await getVoice(parsed.data.voiceAssetId);
  if (!voice) return NextResponse.json({ error: "所选音色不存在或已删除" }, { status: 404 });
  const input = resolveSynthesisRequest(parsed.data, voice);
  const id = crypto.randomUUID();
  const model = modelForMode(input.mode);
  await createGeneration(id, input, model, input.format, voice.id, voiceSnapshot(voice));
  const startedAt = Date.now();
  let release: (() => void) | null = null;
  try {
    release = await generationQueue.acquire(120_000, request.signal);
    await updateGeneration(id, { status: "running" });
    const cloneVoice = input.mode === "clone" ? await resolveCloneVoice(input.voiceAssetId) : undefined;
    const result = await generateSpeech(input, cloneVoice, request.signal);
    const storedBytes = input.format === "pcm16" ? pcm16ToWav(result.bytes) : result.bytes;
    const audioPath = await saveGeneratedAudio(id, storedBytes, input.format);
    const durationMs = input.format === "mp3" ? await mp3DurationMs(storedBytes) : wavDurationMs(storedBytes);
    await updateGeneration(id, { status: "completed", audioPath, durationMs, usageJson: JSON.stringify(result.usage), elapsedMs: Date.now() - startedAt });
    const row = await getGeneration(id);
    return NextResponse.json(row ? toGenerationDto(row) : { id, status: "completed", audioUrl: `/api/generations/${id}/audio` }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "生成失败";
    await updateGeneration(id, { status: "failed", error: message, elapsedMs: Date.now() - startedAt });
    return NextResponse.json({ error: message, generationId: id }, { status: error instanceof MimoApiError ? error.status : error instanceof QueueTimeoutError ? 503 : error instanceof QueueCancelledError ? 409 : 500 });
  } finally {
    release?.();
  }
});
