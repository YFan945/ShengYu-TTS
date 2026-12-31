import { localApi } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { generateSpeech, MimoApiError } from "@/lib/mimo";
import { generationQueue, QueueCancelledError, QueueTimeoutError } from "@/lib/queue";
import { toAudioDataUrl, validateCloneSample } from "@/lib/audio-validation";

export const runtime = "nodejs";

const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

export const POST = localApi(async function POST(request: Request) {
  const declaredLength = Number(request.headers.get("content-length") || NaN);
  if (!Number.isSafeInteger(declaredLength) || declaredLength <= 0) return NextResponse.json({ error: "无法确认样本上传大小" }, { status: 411 });
  if (declaredLength > MAX_UPLOAD_BYTES) return NextResponse.json({ error: "样本文件过大，请上传更短的音频" }, { status: 413 });
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "请求格式无效，请重新上传" }, { status: 400 });
  const file = form.get("file");
  const text = String(form.get("text") || "你好，这里是声屿。愿这段声音，为你的故事带来恰到好处的温度。").trim();
  if (!(file instanceof File)) return NextResponse.json({ error: "请先上传或录制声音样本" }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: "样本文件过大，请上传更短的音频" }, { status: 413 });
  if (form.get("consent") !== "true") return NextResponse.json({ error: "必须确认已获得声音本人授权" }, { status: 400 });
  if (text.length > 16000) return NextResponse.json({ error: "试听文案过长" }, { status: 400 });
  if (!text) return NextResponse.json({ error: "试听文案不能为空" }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  let kind;
  try { kind = validateCloneSample(bytes); } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "样本无效" }, { status: 400 });
  }
  try {
    const release = await generationQueue.acquire(120_000, request.signal);
    try {
      const result = await generateSpeech({ mode: "clone", voiceAssetId: "draft", text, direction: "自然、清晰地展示音色特征", format: "wav" }, toAudioDataUrl(bytes, kind.mime), request.signal);
      return new NextResponse(new Uint8Array(result.bytes), { headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" } });
    } finally { release(); }
  } catch (error) {
    const status = error instanceof MimoApiError ? error.status : error instanceof QueueTimeoutError ? 503 : error instanceof QueueCancelledError ? 409 : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : "试听生成失败" }, { status });
  }
});
