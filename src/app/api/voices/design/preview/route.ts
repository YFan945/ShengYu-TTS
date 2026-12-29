import { localApi, readApiJson } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { z } from "zod";
import { generateSpeech, MimoApiError } from "@/lib/mimo";
import { generationQueue, QueueCancelledError, QueueTimeoutError } from "@/lib/queue";

export const runtime = "nodejs";
const schema = z.object({
  description: z.string().trim().min(1, "请先完善音色描述").max(4000),
  text: z.string().trim().min(1).max(16000).default("你好，这里是声屿。愿这段声音，为你的故事带来恰到好处的温度。"),
});

export const POST = localApi(async function POST(request: Request) {
  const parsed = schema.safeParse(await readApiJson(request));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "试听参数无效" }, { status: 400 });
  let release: (() => void) | null = null;
  try {
    release = await generationQueue.acquire(120_000, request.signal);
    const result = await generateSpeech({ mode: "design", description: parsed.data.description, text: parsed.data.text, optimizeTextPreview: false, format: "wav" }, undefined, request.signal);
    return new NextResponse(new Uint8Array(result.bytes), { headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error instanceof MimoApiError ? error.status : error instanceof QueueTimeoutError ? 503 : error instanceof QueueCancelledError ? 409 : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : "试听生成失败" }, { status });
  } finally {
    release?.();
  }
});
