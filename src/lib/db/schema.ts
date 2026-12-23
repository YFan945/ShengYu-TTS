import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  script: text("script").notNull().default(""),
  defaultMode: text("default_mode").notNull().default("preset"),
  voiceAssetId: text("voice_asset_id"),
  direction: text("direction").notNull().default(""),
  segmentsJson: text("segments_json"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const voiceAssets = sqliteTable("voice_assets", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  recipeJson: text("recipe_json"),
  samplePath: text("sample_path"),
  mimeType: text("mime_type"),
  authorized: integer("authorized", { mode: "boolean" }).notNull().default(false),
  favorite: integer("favorite", { mode: "boolean" }).notNull().default(false),
  origin: text("origin").notNull().default("user"),
  providerVoiceId: text("provider_voice_id"),
  language: text("language").notNull().default("zh"),
  gender: text("gender").notNull().default("neutral"),
  tagsJson: text("tags_json").notNull().default("[]"),
  previewText: text("preview_text"),
  previewAudioPath: text("preview_audio_path"),
  protected: integer("protected", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const generations = sqliteTable("generations", {
  id: text("id").primaryKey(),
  projectId: text("project_id"),
  voiceAssetId: text("voice_asset_id"),
  mode: text("mode").notNull(),
  model: text("model").notNull(),
  status: text("status").notNull(),
  inputJson: text("input_json").notNull(),
  audioPath: text("audio_path"),
  format: text("format").notNull(),
  usageJson: text("usage_json"),
  error: text("error"),
  elapsedMs: integer("elapsed_ms"),
  durationMs: integer("duration_ms"),
  voiceSnapshotJson: text("voice_snapshot_json"),
  deletedAt: integer("deleted_at"),
  purgeAt: integer("purge_at"),
  createdAt: integer("created_at").notNull(),
});

export const consentRecords = sqliteTable("consent_records", {
  id: text("id").primaryKey(),
  voiceAssetId: text("voice_asset_id").notNull(),
  statementVersion: text("statement_version").notNull(),
  confirmedAt: integer("confirmed_at").notNull(),
});
