import { localApi, readApiJson } from "@/lib/request-security";
import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { projects } from "@/lib/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  title: z.string().trim().min(1).max(120).default("未命名作品"),
  script: z.string().max(16000).default(""),
  voiceAssetId: z.string().min(1).nullable().optional(),
  direction: z.string().max(4000).default(""),
});

export const GET = localApi(async function GET() {
  const rows = await db.select().from(projects).orderBy(desc(projects.updatedAt));
  if (rows.length) return NextResponse.json(rows, { headers: { "Cache-Control": "no-store" } });
  // 列表为空时自动创建首个项目；事务内二次检查，避免并发请求产生重复项目。
  const now = Date.now();
  const project = {
    id: crypto.randomUUID(),
    title: "第一段声音",
    script: "雨停以后，城市像刚刚醒来。我们把脚步放慢一点，听见风从树梢经过，也听见自己真正想说的话。",
    defaultMode: "preset",
    voiceAssetId: null,
    direction: "温暖、松弛，像在傍晚的电台里与一位老朋友说话；语速稍慢，句尾自然收住。",
    segmentsJson: null,
    createdAt: now,
    updatedAt: now,
  };
  db.transaction((tx) => {
    const existing = tx.select({ id: projects.id }).from(projects).limit(1).all();
    if (!existing.length) tx.insert(projects).values(project).run();
  });
  return NextResponse.json(await db.select().from(projects).orderBy(desc(projects.updatedAt)), { headers: { "Cache-Control": "no-store" } });
});

export const POST = localApi(async function POST(request: Request) {
  const parsed = createSchema.safeParse(await readApiJson(request));
  if (!parsed.success) return NextResponse.json({ error: "项目名称无效" }, { status: 400 });
  const now = Date.now();
  const project = {
    id: crypto.randomUUID(),
    title: parsed.data.title,
    script: parsed.data.script,
    defaultMode: "preset",
    voiceAssetId: parsed.data.voiceAssetId ?? null,
    direction: parsed.data.direction,
    segmentsJson: null,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(projects).values(project);
  return NextResponse.json(project, { status: 201 });
});

