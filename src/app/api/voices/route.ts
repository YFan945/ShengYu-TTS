import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { voiceAssets } from "@/lib/db/schema";
import { toVoiceDto } from "@/lib/voice-store";

export const runtime = "nodejs";

export async function GET() {
  const rows = await db.select().from(voiceAssets).orderBy(desc(voiceAssets.createdAt));
  return NextResponse.json(rows.map(toVoiceDto));
}
