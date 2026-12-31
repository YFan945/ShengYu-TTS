import "server-only";

import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import * as schema from "./schema";
import { SYSTEM_VOICES, previewTextFor } from "@/lib/voice-catalog";

const dataDir = resolve(/*turbopackIgnore: true*/ process.env.SHENGYU_DATA_DIR || join(process.cwd(), "data"));
mkdirSync(join(dataDir, "audio"), { recursive: true });
mkdirSync(join(dataDir, "voices"), { recursive: true });

const sqlite = new Database(join(dataDir, "mimo-studio.db"));
sqlite.pragma("busy_timeout = 5000");
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, script TEXT NOT NULL DEFAULT '',
    default_mode TEXT NOT NULL DEFAULT 'preset', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS voice_assets (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    recipe_json TEXT, sample_path TEXT, mime_type TEXT, authorized INTEGER NOT NULL DEFAULT 0,
    favorite INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS generations (
    id TEXT PRIMARY KEY, project_id TEXT, voice_asset_id TEXT, mode TEXT NOT NULL, model TEXT NOT NULL,
    status TEXT NOT NULL, input_json TEXT NOT NULL, audio_path TEXT, format TEXT NOT NULL,
    usage_json TEXT, error TEXT, elapsed_ms INTEGER, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS consent_records (
    id TEXT PRIMARY KEY, voice_asset_id TEXT NOT NULL, statement_version TEXT NOT NULL, confirmed_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_generations_created ON generations(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_generations_mode ON generations(mode);
  CREATE INDEX IF NOT EXISTS idx_generations_project ON generations(project_id);
  CREATE INDEX IF NOT EXISTS idx_generations_voice ON generations(voice_asset_id);
`);

function ensureColumn(table: string, column: string, definition: string) {
  const columns = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((item) => item.name === column)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

// Keep schema introspection and ALTER TABLE under the same write lock across workers.
sqlite.transaction(() => {
  for (const [column, definition] of [
    ["voice_asset_id", "TEXT"], ["direction", "TEXT NOT NULL DEFAULT ''"], ["segments_json", "TEXT"],
  ] as const) ensureColumn("projects", column, definition);
  for (const [column, definition] of [
    ["origin", "TEXT NOT NULL DEFAULT 'user'"], ["provider_voice_id", "TEXT"],
    ["language", "TEXT NOT NULL DEFAULT 'zh'"], ["gender", "TEXT NOT NULL DEFAULT 'neutral'"],
    ["tags_json", "TEXT NOT NULL DEFAULT '[]'"], ["preview_text", "TEXT"], ["preview_audio_path", "TEXT"],
    ["protected", "INTEGER NOT NULL DEFAULT 0"], ["updated_at", "INTEGER NOT NULL DEFAULT 0"],
  ] as const) ensureColumn("voice_assets", column, definition);
  for (const [column, definition] of [
    ["duration_ms", "INTEGER"], ["voice_snapshot_json", "TEXT"], ["deleted_at", "INTEGER"], ["purge_at", "INTEGER"],
  ] as const) ensureColumn("generations", column, definition);
}).immediate();

sqlite.exec(`
  CREATE INDEX IF NOT EXISTS idx_voice_assets_kind_origin ON voice_assets(kind, origin);
  CREATE INDEX IF NOT EXISTS idx_generations_deleted_created ON generations(deleted_at, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_generations_purge ON generations(purge_at);
`);

// 上次进程退出时可能残留 queued/running 状态的记录，冷启动时统一标记为失败。
sqlite.prepare("UPDATE generations SET status = 'failed', error = '服务重启，上次生成已中断' WHERE status IN ('queued', 'running')").run();

sqlite.prepare("UPDATE voice_assets SET updated_at = created_at WHERE updated_at = 0").run();
const seed = sqlite.prepare(`INSERT OR IGNORE INTO voice_assets
  (id, kind, name, description, recipe_json, authorized, favorite, origin, provider_voice_id, language, gender, tags_json, preview_text, protected, created_at, updated_at)
  VALUES (@id, @kind, @name, @description, @recipeJson, 0, 0, @origin, @providerVoiceId, @language, @gender, @tagsJson, @previewText, 1, @createdAt, @updatedAt)`);
const now = Date.now();
const seedAll = sqlite.transaction(() => {
  for (const voice of SYSTEM_VOICES) seed.run({
    ...voice, recipeJson: voice.recipe ? JSON.stringify(voice.recipe) : null,
    origin: voice.kind === "preset" ? "official" : "builtin", providerVoiceId: voice.providerVoiceId || null,
    tagsJson: JSON.stringify(voice.tags), previewText: previewTextFor(voice.language), createdAt: now, updatedAt: now,
  });
});
seedAll();

export const db = drizzle(sqlite, { schema });

// WAL 无自动检查点时会无限增长，断电也有丢数据风险；在低频路径上主动截断。
export function checkpointWal() {
  sqlite.pragma("wal_checkpoint(TRUNCATE)");
}
