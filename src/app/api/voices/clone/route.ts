import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { consentRecords, voiceAssets } from "@/lib/db/schema";
import { validateCloneSample } from "@/lib/audio-validation";
import { deleteDataFile, readDataFile, saveVoiceSample } from "@/lib/storage";
import { cloneVoiceSignature, normalizeVoiceText } from "@/lib/voice-dedup";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  const name = String(form.get("name") || "").trim();
  const description = String(form.get("description") || "").trim();
  const previewText = String(form.get("previewText") || "").trim() || "你好，这里是声屿。愿这段声音，为你的故事带来恰到好处的温度。";
  const consent = form.get("consent") === "true";
  if (!(file instanceof File) || !name) return NextResponse.json({ error: "请选择样本并填写音色名称" }, { status: 400 });
  if (!consent) return NextResponse.json({ error: "必须确认已获得声音本人授权" }, { status: 400 });

  const bytes = Buffer.from(await file.arrayBuffer());
  let kind;
  try { kind = validateCloneSample(bytes); } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "样本无效" }, { status: 400 });
  }

  const signature = cloneVoiceSignature(bytes, { name, description, previewText });
  const existing = await db.select({
    id: voiceAssets.id,
    name: voiceAssets.name,
    description: voiceAssets.description,
    previewText: voiceAssets.previewText,
    samplePath: voiceAssets.samplePath,
  }).from(voiceAssets).where(and(eq(voiceAssets.kind, "clone"), eq(voiceAssets.origin, "user")));
  for (const item of existing) {
    if (!item.samplePath) continue;
    try {
      const existingBytes = await readDataFile(item.samplePath);
      const existingSignature = cloneVoiceSignature(existingBytes, {
        name: item.name,
        description: item.description,
        previewText: item.previewText || "",
      });
      if (signature === existingSignature) {
        return NextResponse.json({
          code: "DUPLICATE_VOICE",
          error: "相同的声音样本、内容和提示词已经保存，无需重复创建。",
          existingId: item.id,
        }, { status: 409 });
      }
    } catch {
      // 单个历史样本缺失时继续检查其他音色，不影响本次保存。
    }
  }

  const id = crypto.randomUUID();
  let samplePath: string | null = null;
  try {
    samplePath = await saveVoiceSample(id, `sample${kind.extension}`, bytes);
    const now = Date.now();
    db.transaction((tx) => {
      tx.insert(voiceAssets).values({ id, kind: "clone", name: normalizeVoiceText(name).slice(0, 80), description: normalizeVoiceText(description).slice(0, 800), samplePath, mimeType: kind.mime, authorized: true, favorite: false, origin: "user", language: "zh", gender: "neutral", tagsJson: "[]", previewText: normalizeVoiceText(previewText), protected: false, createdAt: now, updatedAt: now }).run();
      tx.insert(consentRecords).values({ id: crypto.randomUUID(), voiceAssetId: id, statementVersion: "voice-consent-v1", confirmedAt: now }).run();
    });
    return NextResponse.json({ id, kind: "clone", name, description, mimeType: kind.mime, authorized: true, createdAt: now }, { status: 201 });
  } catch (error) {
    await deleteDataFile(samplePath);
    return NextResponse.json({ error: error instanceof Error ? error.message : "保存克隆音色失败" }, { status: 500 });
  }
}
