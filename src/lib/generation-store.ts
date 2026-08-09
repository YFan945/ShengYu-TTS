import "server-only";

import { and, desc, eq, gte, isNotNull, isNull, like, lte } from "drizzle-orm";
import { db } from "@/lib/db";
import { generations } from "@/lib/db/schema";
import type { GenerationDto, GenerationRequest, OutputFormat, StudioMode } from "@/lib/types";

type GenerationRow = typeof generations.$inferSelect;

function safeJson<T>(value: string | null): T | null {
  if (!value) return null;
  try { return JSON.parse(value) as T; } catch { return null; }
}

export function toGenerationDto(row: GenerationRow): GenerationDto {
  return {
    id: row.id,
    projectId: row.projectId,
    voiceAssetId: row.voiceAssetId,
    mode: row.mode as StudioMode,
    model: row.model,
    status: row.status as GenerationDto["status"],
    input: safeJson<GenerationRequest>(row.inputJson)!,
    audioUrl: row.audioPath ? `/api/generations/${row.id}/audio` : null,
    format: row.format as OutputFormat,
    usage: safeJson<Record<string, unknown>>(row.usageJson),
    error: row.error,
    elapsedMs: row.elapsedMs,
    durationMs: row.durationMs,
    voiceSnapshot: safeJson<GenerationDto["voiceSnapshot"]>(row.voiceSnapshotJson),
    deletedAt: row.deletedAt,
    purgeAt: row.purgeAt,
    createdAt: row.createdAt,
  };
}

export async function createGeneration(id: string, input: GenerationRequest, model: string, format: OutputFormat, voiceAssetId?: string, snapshot?: object) {
  await db.insert(generations).values({
    id,
    projectId: input.projectId || null,
    voiceAssetId: voiceAssetId || (input.mode === "clone" ? input.voiceAssetId : null),
    mode: input.mode,
    model,
    status: "queued",
    inputJson: JSON.stringify(input),
    format,
    voiceSnapshotJson: snapshot ? JSON.stringify(snapshot) : null,
    createdAt: Date.now(),
  });
}

export async function updateGeneration(id: string, values: Partial<typeof generations.$inferInsert>) {
  await db.update(generations).set(values).where(eq(generations.id, id));
}

export async function getGeneration(id: string) {
  const rows = await db.select().from(generations).where(eq(generations.id, id)).limit(1);
  return rows[0] || null;
}

export async function listGenerations(filters: { mode?: string; status?: string; projectId?: string; from?: number; to?: number; query?: string; trash?: boolean }) {
  const conditions = [];
  conditions.push(filters.trash ? isNotNull(generations.deletedAt) : isNull(generations.deletedAt));
  if (filters.mode) conditions.push(eq(generations.mode, filters.mode));
  if (filters.status) conditions.push(eq(generations.status, filters.status));
  if (filters.projectId) conditions.push(eq(generations.projectId, filters.projectId));
  if (filters.from) conditions.push(gte(generations.createdAt, filters.from));
  if (filters.to) conditions.push(lte(generations.createdAt, filters.to));
  if (filters.query) conditions.push(like(generations.inputJson, `%${filters.query}%`));
  return db.select().from(generations)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(generations.createdAt))
    .limit(100);
}
