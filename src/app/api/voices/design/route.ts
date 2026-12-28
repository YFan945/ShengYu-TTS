import { localApi, readApiJson } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { voiceAssets } from "@/lib/db/schema";
import { normalizeVoiceText } from "@/lib/voice-dedup";

export const runtime = "nodejs";

const schema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(4000),
  recipe: z.record(z.string(), z.string()).default({}),
  tags: z.array(z.string().trim().min(1).max(20)).max(8).optional(),
});

export const POST = localApi(async function POST(request: Request) {
  const parsed = schema.safeParse(await readApiJson(request));
  if (!parsed.success) return NextResponse.json({ error: "音色设计配方不完整" }, { status: 400 });
  const description = normalizeVoiceText(parsed.data.description);
  const existing = await db.select({ id: voiceAssets.id, description: voiceAssets.description })
    .from(voiceAssets)
    .where(and(eq(voiceAssets.kind, "design"), eq(voiceAssets.origin, "user")));
  const duplicate = existing.find((item) => normalizeVoiceText(item.description) === description);
  if (duplicate) {
    return NextResponse.json({
      code: "DUPLICATE_VOICE",
      error: "相同的音色内容和提示词已经保存，无需重复创建。",
      existingId: duplicate.id,
    }, { status: 409 });
  }
  const customTags = Array.from(new Set((parsed.data.tags || []).map((t) => t.trim()).filter(Boolean))).slice(0, 8);
  const fallbackTags = Object.values(parsed.data.recipe).filter(Boolean).slice(0, 6);
  const asset = {
    id: crypto.randomUUID(), kind: "design", name: parsed.data.name,
    description, recipeJson: JSON.stringify(parsed.data.recipe),
    authorized: false, favorite: false, origin: "user", language: "zh", gender: parsed.data.recipe.gender || "neutral",
    tagsJson: JSON.stringify(customTags.length ? customTags : fallbackTags), previewText: "你好，这里是声屿。愿这段声音，为你的故事带来恰到好处的温度。",
    protected: false, createdAt: Date.now(), updatedAt: Date.now(),
  };
  await db.insert(voiceAssets).values(asset);
  return NextResponse.json(asset, { status: 201 });
});
