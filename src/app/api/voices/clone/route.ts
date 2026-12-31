import { localApi } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { consentRecords, voiceAssets } from "@/lib/db/schema";
import { validateCloneSample } from "@/lib/audio-validation";
import { deleteDataFile, readDataFile, saveVoiceSample } from "@/lib/storage";
import { cloneVoiceSignature, normalizeVoiceText } from "@/lib/voice-dedup";

export const runtime = "nodejs";

const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

export const POST = localApi(async function POST(request: Request) {
  const declaredLength = Number(request.headers.get("content-length") || NaN);
  if (!Number.isSafeInteger(declaredLength) || declaredLength <= 0) return NextResponse.json({ error: "无法确认样本上传大小" }, { status: 411 });
  if (declaredLength > MAX_UPLOAD_BYTES) return NextResponse.json({ error: "样本文件过大，请上传更短的音频" }, { status: 413 });
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "请求格式无效，请重新上传" }, { status: 400 });
  const file = form.get("file");
  const name = String(form.get("name") || "").trim();
  const description = String(form.get("description") || "").trim();
  const previewText = String(form.get("previewText") || "").trim() || "你好，这里是声屿。愿这段声音，为你的故事带来恰到好处的温度。";
  const consent = form.get("consent") === "true";
  let tags: string[] = [];
  const rawTags = form.get("tags");
  if (typeof rawTags === "string" && rawTags.trim()) {
    try {
      const parsed = JSON.parse(rawTags);
      if (Array.isArray(parsed)) {
        tags = Array.from(
          new Set(
            parsed
              .filter((item): item is string => typeof item === "string")
              .map((item) => item.trim().slice(0, 20))
              .filter(Boolean),
          ),
        ).slice(0, 8);
      }
    } catch { /* ignore invalid tags payload */ }
  }
  if (!(file instanceof File) || !name) return NextResponse.json({ error: "请选择样本并填写音色名称" }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: "样本文件过大，请上传更短的音频" }, { status: 413 });
  if (name.length > 80 || description.length > 4000 || previewText.length > 16000) return NextResponse.json({ error: "音色名称、备注或试听文案过长" }, { status: 400 });
  if (!consent) return NextResponse.json({ error: "必须确认已获得声音本人授权" }, { status: 400 });

  const bytes = Buffer.from(await file.arrayBuffer());
  let kind;
  try { kind = validateCloneSample(bytes); } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "样本无效" }, { status: 400 });
  }

  const normalizedName = normalizeVoiceText(name).slice(0, 80);
  const normalizedDescription = normalizeVoiceText(description).slice(0, 800);
  const normalizedPreviewText = normalizeVoiceText(previewText);
  const signature = cloneVoiceSignature(bytes, {
    name: normalizedName,
    description: normalizedDescription,
    previewText: normalizedPreviewText,
  });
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
      tx.insert(voiceAssets).values({ id, kind: "clone", name: normalizedName, description: normalizedDescription, samplePath, mimeType: kind.mime, authorized: true, favorite: false, origin: "user", language: "zh", gender: "neutral", tagsJson: JSON.stringify(tags), previewText: normalizedPreviewText, protected: false, createdAt: now, updatedAt: now }).run();
      tx.insert(consentRecords).values({ id: crypto.randomUUID(), voiceAssetId: id, statementVersion: "voice-consent-v1", confirmedAt: now }).run();
    });
    return NextResponse.json({ id, kind: "clone", name: normalizedName, description: normalizedDescription, tags, mimeType: kind.mime, authorized: true, createdAt: now }, { status: 201 });
  } catch (error) {
    await deleteDataFile(samplePath);
    return NextResponse.json({ error: error instanceof Error ? error.message : "保存克隆音色失败" }, { status: 500 });
  }
});
