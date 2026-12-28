import { localApi } from "@/lib/request-security";
import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { voiceAssets } from "@/lib/db/schema";
import { toVoiceDto } from "@/lib/voice-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = localApi(async function GET() {
  const rows = await db.select().from(voiceAssets).orderBy(desc(voiceAssets.createdAt));
  // 收藏、编辑、删除或新建音色后会立即刷新列表，禁用客户端陈旧缓存避免状态回弹。
  return NextResponse.json(rows.map(toVoiceDto), { headers: { "Cache-Control": "no-store" } });
});
