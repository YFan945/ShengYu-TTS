import "server-only";

import { and, desc, eq, gte, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { generations } from "@/lib/db/schema";
import { deleteDataFile } from "@/lib/storage";
import type { SQL } from "drizzle-orm";
import { parseGenerationInput } from "@/lib/generation-input";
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
    input: parseGenerationInput(row.inputJson),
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

export async function listGenerations(filters: { mode?: string; status?: string; projectId?: string; origin?: string; from?: number; to?: number; query?: string; trash?: boolean; limit?: number; offset?: number }) {
  const conditions = [];
  conditions.push(filters.trash ? isNotNull(generations.deletedAt) : isNull(generations.deletedAt));
  if (filters.mode) conditions.push(eq(generations.mode, filters.mode));
  if (filters.status) conditions.push(eq(generations.status, filters.status));
  if (filters.projectId) conditions.push(eq(generations.projectId, filters.projectId));
  if (filters.origin) {
    // 与历史页旧版客户端过滤规则一致：无快照时按模式推断来源。
    conditions.push(sql`(CASE WHEN ${generations.voiceSnapshotJson} IS NULL THEN (CASE WHEN ${generations.mode} = 'preset' THEN 'official' ELSE 'user' END) ELSE json_extract(${generations.voiceSnapshotJson}, '$.origin') END) = ${filters.origin}`);
  }
  if (filters.from) conditions.push(gte(generations.createdAt, filters.from));
  if (filters.to) conditions.push(lte(generations.createdAt, filters.to));
  if (filters.query) {
    // LIKE 中 %、_、\ 都是通配符/转义符，必须转义成字面量再匹配。
    const pattern = `%${filters.query.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    conditions.push(sql`${generations.inputJson} LIKE ${pattern} ESCAPE ${"\\"}`);
  }
  const where = conditions.length ? and(...conditions) : undefined;
  const rows = await db.select().from(generations)
    .where(where)
    .orderBy(desc(generations.createdAt))
    .limit(filters.limit ?? 100)
    .offset(filters.offset ?? 0);
  const [countRow] = await db.select({ total: sql<number>`count(*)` }).from(generations).where(where);
  return { rows, total: Number(countRow?.total || 0) };
}

export async function removeGenerationFiles(conditions: SQL) {
  const removed = db.delete(generations).where(conditions).returning().all();
  let failures = 0;
  for (const row of removed) {
    try {
      await deleteDataFile(row.audioPath);
    } catch {
      // Retain records whose file could not be removed, so cleanup can be retried.
      await db.insert(generations).values(row).onConflictDoNothing();
      failures += 1;
    }
  }
  return { count: removed.length - failures, failures };
}
