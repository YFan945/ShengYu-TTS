import "server-only";

import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { voiceAssets } from "@/lib/db/schema";
import { readDataFile } from "@/lib/storage";
import { toAudioDataUrl } from "@/lib/audio-validation";

export async function resolveCloneVoice(id: string): Promise<string> {
  const rows = await db.select().from(voiceAssets).where(eq(voiceAssets.id, id)).limit(1);
  const asset = rows[0];
  if (!asset || asset.kind !== "clone" || !asset.samplePath || !asset.mimeType) {
    throw new Error("克隆音色不存在或样本已失效");
  }
  if (!asset.authorized) throw new Error("该克隆音色缺少有效授权确认");
  return toAudioDataUrl(await readDataFile(asset.samplePath), asset.mimeType);
}

