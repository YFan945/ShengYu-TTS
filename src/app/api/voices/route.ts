import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { voiceAssets } from "@/lib/db/schema";
import { toVoiceDto } from "@/lib/voice-store";

export const runtime = "nodejs";

export async function GET() {
  const rows = await db.select().from(voiceAssets).orderBy(desc(voiceAssets.createdAt));
  // 音色列表变化不频繁，短缓存可减少页面切换时的重复拉取。
  return NextResponse.json(rows.map(toVoiceDto), { headers: { "Cache-Control": "private, max-age=15" } });
}
