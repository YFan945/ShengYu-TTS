import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { voiceAssets } from "@/lib/db/schema";
import type { GenerationRequest, SynthesisRequest, VoiceAssetDto } from "@/lib/types";
import { previewTextFor } from "@/lib/voice-catalog";

export type VoiceRow = typeof voiceAssets.$inferSelect;

function safeTags(value: string | null): string[] { try { return JSON.parse(value || "[]"); } catch { return []; } }

export function voiceCapabilities(kind: string) {
  return { streaming: kind !== "design", direction: true, tags: true, singing: kind === "preset" };
}

export function toVoiceDto(row: VoiceRow): VoiceAssetDto {
  return {
    id: row.id, kind: row.kind as VoiceAssetDto["kind"], origin: row.origin as VoiceAssetDto["origin"],
    name: row.name, description: row.description, providerVoiceId: row.providerVoiceId,
    language: row.language, gender: row.gender, tags: safeTags(row.tagsJson), authorized: row.authorized,
    favorite: row.favorite, protected: row.protected, hasSample: Boolean(row.samplePath),
    previewAudioUrl: row.previewAudioPath ? `/api/voices/${row.id}/preview/audio?v=${row.updatedAt}` : null,
    sampleAudioUrl: row.samplePath ? `/api/voices/${row.id}/sample/audio` : null,
    previewText: row.previewText || previewTextFor(row.language), createdAt: row.createdAt, updatedAt: row.updatedAt,
    capabilities: voiceCapabilities(row.kind),
  };
}

export async function getVoice(id: string) {
  return (await db.select().from(voiceAssets).where(eq(voiceAssets.id, id)).limit(1))[0] || null;
}

export function voiceSnapshot(row: VoiceRow) {
  return { id: row.id, name: row.name, kind: row.kind, origin: row.origin, description: row.description };
}

export function resolveSynthesisRequest(input: SynthesisRequest, voice: VoiceRow): GenerationRequest {
  const shared = { projectId: input.projectId, text: input.text, format: input.format };
  if (voice.kind === "preset") return { ...shared, mode: "preset", voice: voice.providerVoiceId as GenerationRequest & string, direction: input.direction } as GenerationRequest;
  if (voice.kind === "design") {
    const performance = input.direction ? `\n演绎要求：${input.direction}` : "";
    return { ...shared, mode: "design", description: `${voice.description}${performance}`.slice(0, 4000), optimizeTextPreview: false };
  }
  return { ...shared, mode: "clone", voiceAssetId: voice.id, direction: input.direction };
}
