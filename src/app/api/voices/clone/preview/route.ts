import { NextResponse } from "next/server";
import { generateSpeech, MimoApiError } from "@/lib/mimo";
import { generationQueue } from "@/lib/queue";
import { toAudioDataUrl, validateCloneSample } from "@/lib/audio-validation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  const text = String(form.get("text") || "你好，这里是声屿。愿这段声音，为你的故事带来恰到好处的温度。").trim();
  if (!(file instanceof File)) return NextResponse.json({ error: "请先上传或录制声音样本" }, { status: 400 });
  if (!text) return NextResponse.json({ error: "试听文案不能为空" }, { status: 400 });
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const kind = validateCloneSample(bytes);
    const release = await generationQueue.acquire();
    try {
      const result = await generateSpeech({ mode: "clone", voiceAssetId: "draft", text, direction: "自然、清晰地展示音色特征", format: "wav" }, toAudioDataUrl(bytes, kind.mime));
      return new NextResponse(new Uint8Array(result.bytes), { headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" } });
    } finally { release(); }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "试听生成失败" }, { status: error instanceof MimoApiError ? error.status : 500 });
  }
}
