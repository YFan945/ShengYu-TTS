import { localApi, readApiJson } from "@/lib/request-security";
import { synthesisRequestSchema, type StreamEvent } from "@/lib/types";
import { createGeneration, getGeneration, toGenerationDto, updateGeneration } from "@/lib/generation-store";
import { MimoApiError, modelForMode, openSpeechStream, readAudioStream } from "@/lib/mimo";
import { generationQueue } from "@/lib/queue";
import { pcm16ToWav, saveGeneratedAudio, wavDurationMs } from "@/lib/storage";
import { resolveCloneVoice } from "@/lib/clone-voice";
import { getVoice, resolveSynthesisRequest, voiceSnapshot } from "@/lib/voice-store";

export const runtime = "nodejs";

export const POST = localApi(async function POST(request: Request) {
  const parsed = synthesisRequestSchema.safeParse(await readApiJson(request));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message || "生成参数无效" }, { status: 400 });
  const voice = await getVoice(parsed.data.voiceAssetId);
  if (!voice) return Response.json({ error: "所选音色不存在或已删除" }, { status: 404 });
  if (voice.kind === "design") return Response.json({ error: "设计音色当前不支持低延迟流式试听" }, { status: 400 });
  const input = { ...resolveSynthesisRequest(parsed.data, voice), format: "pcm16" as const };
  const id = crypto.randomUUID();
  const model = modelForMode(input.mode);
  await createGeneration(id, input, model, "pcm16", voice.id, voiceSnapshot(voice));
  const encoder = new TextEncoder();
  const startedAt = Date.now();

  // 客户端断开时中止上游 MiMo 请求，避免继续消耗配额。
  const upstream = new AbortController();
  let clientGone = false;
  let release: (() => void) | null = null;
  const releaseOnce = () => {
    const fn = release;
    release = null;
    fn?.();
  };
  const disconnect = () => {
    if (clientGone) return;
    clientGone = true;
    upstream.abort();

  };
  request.signal.addEventListener("abort", disconnect, { once: true });
  if (request.signal.aborted) disconnect();

  const send = (controller: ReadableStreamDefaultController, event: StreamEvent) => {
    if (clientGone) return;
    try {
      controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
    } catch {
      disconnect();
    }
  };

  const stream = new ReadableStream({
    async start(controller) {
      send(controller, { type: "metadata", generationId: id, sampleRate: 24000 });
      const buffers: Buffer[] = [];
      let saved = false;
      try {
        release = await generationQueue.acquire(120_000, upstream.signal);
        if (clientGone) return;
        await updateGeneration(id, { status: "running" });
        const cloneVoice = input.mode === "clone" ? await resolveCloneVoice(input.voiceAssetId) : undefined;
        const response = await openSpeechStream(input, cloneVoice, upstream.signal);
        for await (const data of readAudioStream(response)) {
          buffers.push(Buffer.from(data, "base64"));
          send(controller, { type: "audio", data });
        }
        if (clientGone) return;
        if (!buffers.length) throw new MimoApiError("流式响应结束，但没有收到音频数据。", 502);
        const wav = pcm16ToWav(Buffer.concat(buffers));
        const audioPath = await saveGeneratedAudio(id, wav, "pcm16");
        await updateGeneration(id, { status: "completed", audioPath, durationMs: wavDurationMs(wav), elapsedMs: Date.now() - startedAt });
        saved = true;
        const row = await getGeneration(id);
        if (!row) throw new Error("生成记录写入失败");
        send(controller, { type: "done", generation: toGenerationDto(row) });
      } catch (error) {
        if (clientGone || saved) return;
        const message = error instanceof Error ? error.message : "流式生成失败";
        await updateGeneration(id, { status: "failed", error: message, elapsedMs: Date.now() - startedAt });
        send(controller, { type: "error", message, code: error instanceof MimoApiError ? error.status : 500 });
      } finally {
        request.signal.removeEventListener("abort", disconnect);
        releaseOnce();
        if (clientGone && !saved) {
          await updateGeneration(id, { status: "failed", error: "客户端中断了本次生成", elapsedMs: Date.now() - startedAt }).catch(() => undefined);
        }
        if (!clientGone) {
          try { controller.close(); } catch { /* stream already closed */ }
        }
      }
    },
    cancel() {
      disconnect();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Generation-Id": id },
  });
});
