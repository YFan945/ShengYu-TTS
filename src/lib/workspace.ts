import "server-only";
import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { strFromU8, strToU8, unzip, zip } from "fflate";
import { db } from "@/lib/db";
import { consentRecords, generations, projects, voiceAssets } from "@/lib/db/schema";
import { DATA_ROOT, deleteDataFile, readDataFile, resolveDataPath } from "@/lib/storage";
import { parseGenerationInput } from "@/lib/generation-input";
import { relinkBackupSegments, isSafeBackupPath } from "@/lib/workspace-rules";

type BackupManifest = { version: 1; createdAt: number; tables: { projects: Array<typeof projects.$inferSelect>; voices: Array<typeof voiceAssets.$inferSelect>; generations: Array<typeof generations.$inferSelect>; consents: Array<typeof consentRecords.$inferSelect> }; files: string[] };

type AndroidBackupManifest = {
  schemaVersion: number;
  exportedAt?: number;
  projects?: Array<{ id?: string; title?: string; script?: string; defaultMode?: string; voiceId?: string; direction?: string; segmentsJson?: string; updatedAt?: number }>;
  voices?: Array<{ id?: string; kind?: string; origin?: string; name?: string; description?: string; value?: string; language?: string; gender?: string; tags?: string; previewText?: string; authorized?: boolean; protected?: boolean; favorite?: boolean; createdAt?: number; archiveSamplePath?: string; archivePreviewPath?: string }>;
  generations?: Array<{ id?: string; projectId?: string; voiceId?: string; voiceName?: string; mode?: string; source?: string; model?: string; format?: string; status?: string; text?: string; direction?: string; usage?: string; error?: string; elapsedMs?: number; durationMs?: number; createdAt?: number; deletedAt?: number; purgeAt?: number; archiveAudioPath?: string }>;
};

const RESTORE_DIRS = new Set(["audio", "voices", "previews"]);

async function dirSize(path: string): Promise<number> {
  try { const info = await stat(path); if (info.isFile()) return info.size; const entries = await readdir(path, { withFileTypes: true }); let total = 0; for (const entry of entries) { const target = join(path, entry.name); total += entry.isDirectory() ? await dirSize(target) : (await stat(target)).size; } return total; } catch { return 0; }
}

export async function workspaceStats() {
  const [[projectCount], [voiceCount], generationRows] = await Promise.all([
    db.select({ total: sql<number>`count(*)` }).from(projects),
    db.select({ total: sql<number>`count(*)` }).from(voiceAssets),
    db.select({ deletedAt: generations.deletedAt, audioPath: generations.audioPath }).from(generations),
  ]);
  const trash = generationRows.filter((row) => row.deletedAt);
  let trashBytes = 0; for (const row of trash) if (row.audioPath) trashBytes += await dirSize(resolveDataPath(row.audioPath));
  const [dbMain, dbWal, dbShm, audioBytes, voiceBytes, previewBytes, backupBytes] = await Promise.all([
    dirSize(join(DATA_ROOT, "mimo-studio.db")),
    dirSize(join(DATA_ROOT, "mimo-studio.db-wal")),
    dirSize(join(DATA_ROOT, "mimo-studio.db-shm")),
    dirSize(join(DATA_ROOT, "audio")),
    dirSize(join(DATA_ROOT, "voices")),
    dirSize(join(DATA_ROOT, "previews")),
    dirSize(join(DATA_ROOT, "backups")),
  ]);
  let lastBackupAt: number | null = null; try { lastBackupAt = (await stat(join(DATA_ROOT, ".last-backup"))).mtimeMs; } catch { /* no backup yet */ }
  return {
    dataRoot: DATA_ROOT,
    counts: { projects: Number(projectCount?.total || 0), voices: Number(voiceCount?.total || 0), generations: generationRows.length - trash.length, trash: trash.length },
    lastBackupAt,
    bytes: { database: dbMain + dbWal + dbShm, audio: audioBytes, voices: voiceBytes, previews: previewBytes, backups: backupBytes, trash: trashBytes },
  };
}

export async function purgeExpired() {
  const rows = await db.select({ id: generations.id, audioPath: generations.audioPath }).from(generations).where(and(isNotNull(generations.purgeAt), lt(generations.purgeAt, Date.now())));
  if (!rows.length) return 0;
  await Promise.all(rows.map((row) => deleteDataFile(row.audioPath)));
  await db.delete(generations).where(inArray(generations.id, rows.map((row) => row.id)));
  return rows.length;
}

export async function createBackup(): Promise<Uint8Array> {
  const [projectRows, voices, generationRows, consents] = await Promise.all([db.select().from(projects), db.select().from(voiceAssets), db.select().from(generations), db.select().from(consentRecords)]);
  const files = [...new Set([...voices.flatMap((v) => [v.samplePath, v.previewAudioPath]), ...generationRows.map((g) => g.audioPath)].filter(Boolean) as string[])];
  const manifest: BackupManifest = { version: 1, createdAt: Date.now(), tables: { projects: projectRows, voices, generations: generationRows, consents }, files };
  const entries: Record<string, Uint8Array> = { "manifest.json": strToU8(JSON.stringify(manifest)) };
  for (const path of files) { try { entries[`files/${path}`] = await readDataFile(path); } catch { /* missing media is noted by absence */ } }
  // 异步压缩，避免大备份冻结事件循环（阻塞期间所有合成流都会停摆）。
  const result = await new Promise<Uint8Array>((resolve, reject) => {
    zip(entries, { level: 6 }, (error, data) => (error ? reject(new Error("备份压缩失败")) : resolve(data)));
  });
  await writeFile(join(DATA_ROOT, ".last-backup"), String(manifest.createdAt));
  return result;
}

export async function restoreBackup(bytes: Uint8Array) {
  if (bytes.byteLength > 500 * 1024 * 1024) throw new Error("备份文件不能超过 500 MB");
  let entries: Record<string, Uint8Array>;
  try {
    entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
      unzip(bytes, {}, (error, data) => (error ? reject(error) : resolve(data)));
    });
  } catch { throw new Error("备份 ZIP 无法解压"); }
  if (Object.keys(entries).some((path) => !isSafeBackupPath(path))) throw new Error("备份中包含不安全路径");
  const raw = entries["manifest.json"]; if (!raw) throw new Error("备份缺少 manifest.json");
  const parsedManifest = JSON.parse(strFromU8(raw)) as Partial<BackupManifest & AndroidBackupManifest>;
  const isWebManifest = parsedManifest.version === 1 && Boolean(parsedManifest.tables);
  const isAndroidManifest = typeof parsedManifest.schemaVersion === "number" && parsedManifest.schemaVersion >= 2 && (Array.isArray(parsedManifest.projects) || Array.isArray(parsedManifest.voices) || Array.isArray(parsedManifest.generations));
  if (!isWebManifest && !isAndroidManifest) throw new Error("不支持的备份版本");

  const restoredAudio = new Map<string, string>();
  const projectDrafts: Array<{ id: string; voiceId: string | null; segments: string | null }> = [];
  const projectIds = new Map<string, string>();
  const voiceIds = new Map<string, string>();
  const fileMap = new Map<string, string>(); const writtenFiles: string[] = []; const stamp = Date.now();
  const writeRestoredEntry = async (archiveKey: string, originalPath: string) => {
    if (!isSafeBackupPath(originalPath)) throw new Error("备份文件路径无效");
    const content = entries[archiveKey];
    if (!content) return null;
    if (content.byteLength > 100 * 1024 * 1024) throw new Error("备份内单个文件超过 100 MB");
    const topDir = originalPath.split(/[\\/]/)[0] || "";
    const bucket = RESTORE_DIRS.has(topDir) ? topDir : "audio";
    const target = `${bucket}/restored-${stamp}-${crypto.randomUUID()}-${basename(originalPath)}`;
    const absolute = resolveDataPath(target);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, content);
    writtenFiles.push(target);
    return target;
  };

  const relinkProjects = (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => {
    for (const draft of projectDrafts) {
      tx.update(projects).set({
        voiceAssetId: draft.voiceId ? voiceIds.get(draft.voiceId) || draft.voiceId : null,
        segmentsJson: relinkBackupSegments(draft.segments, voiceIds, restoredAudio),
      }).where(eq(projects.id, draft.id)).run();
    }
  };

  try {
    const now = Date.now();
    if (isAndroidManifest) {
      const manifest = parsedManifest as AndroidBackupManifest;
      for (const item of manifest.voices || []) {
        if (item.archiveSamplePath) {
          const saved = await writeRestoredEntry(item.archiveSamplePath, item.archiveSamplePath);
          if (saved) fileMap.set(item.archiveSamplePath, saved);
        }
        if (item.archivePreviewPath) {
          const saved = await writeRestoredEntry(item.archivePreviewPath, item.archivePreviewPath);
          if (saved) fileMap.set(item.archivePreviewPath, saved);
        }
      }
      for (const item of manifest.generations || []) {
        if (item.archiveAudioPath) {
          const saved = await writeRestoredEntry(item.archiveAudioPath, item.archiveAudioPath);
          if (saved) fileMap.set(item.archiveAudioPath, saved);
        }
      }

      let restoredVoices = 0;
      db.transaction((tx) => {
        for (const item of manifest.projects || []) {
          const id = crypto.randomUUID();
          if (item.id) projectIds.set(item.id, id);
          projectDrafts.push({ id, voiceId: item.voiceId || null, segments: item.segmentsJson || null });
          tx.insert(projects).values({
            id,
            title: `${item.title || "移动端项目"} · 恢复`,
            script: item.script || "",
            defaultMode: item.defaultMode === "design" || item.defaultMode === "clone" ? item.defaultMode : "preset",
            voiceAssetId: item.voiceId || null,
            direction: item.direction || "",
            segmentsJson: item.segmentsJson || null,
            createdAt: item.updatedAt || now,
            updatedAt: now,
          }).run();
        }
        for (const item of manifest.voices || []) {
          if (item.protected) continue;
          const id = crypto.randomUUID();
          if (item.id) voiceIds.set(item.id, id);
          restoredVoices += 1;
          const kind = item.kind === "clone" ? "clone" : "design";
          const samplePath = item.archiveSamplePath ? fileMap.get(item.archiveSamplePath) || null : null;
          const previewAudioPath = item.archivePreviewPath ? fileMap.get(item.archivePreviewPath) || null : null;
          const tags = (item.tags || "").split(",").map((t) => t.trim()).filter(Boolean);
          tx.insert(voiceAssets).values({
            id,
            kind,
            name: `${item.name || "移动端音色"} · 恢复`.slice(0, 80),
            description: (kind === "design" ? (item.value || item.description) : item.description) || "",
            recipeJson: kind === "design" ? JSON.stringify({ description: item.value || item.description || "" }) : null,
            samplePath,
            mimeType: samplePath ? (samplePath.endsWith(".mp3") ? "audio/mpeg" : "audio/wav") : null,
            authorized: Boolean(item.authorized),
            favorite: Boolean(item.favorite),
            origin: "user",
            providerVoiceId: null,
            language: item.language === "en" ? "en" : "zh",
            gender: item.gender || "neutral",
            tagsJson: JSON.stringify(tags),
            previewText: item.previewText || null,
            previewAudioPath,
            protected: false,
            createdAt: item.createdAt || now,
            updatedAt: now,
          }).run();
          if (kind === "clone" && item.authorized) {
            tx.insert(consentRecords).values({ id: crypto.randomUUID(), voiceAssetId: id, statementVersion: "voice-consent-v1", confirmedAt: item.createdAt || now }).run();
          }
        }
        for (const item of manifest.generations || []) {
          const id = crypto.randomUUID();
          const mode = item.mode === "design" ? "design" : item.mode === "clone" ? "clone" : "preset";
          const format = item.format === "mp3" ? "mp3" : item.format === "pcm16" ? "pcm16" : "wav";
          const mappedVoiceId = item.voiceId ? voiceIds.get(item.voiceId) || item.voiceId : null;
          const projectId = item.projectId ? projectIds.get(item.projectId) || null : null;
          const inputPayload = mode === "design"
            ? { mode: "design", text: item.text || "", description: item.direction || item.voiceName || "自定义音色", optimizeTextPreview: !item.text, format }
            : mode === "clone"
              ? { mode: "clone", text: item.text || "移动端音频", voiceAssetId: mappedVoiceId || "restored", direction: item.direction || "", format }
              : { mode: "preset", text: item.text || "移动端音频", voice: "mimo_default", direction: item.direction || "", format };
          const audioPath = item.archiveAudioPath ? fileMap.get(item.archiveAudioPath) || null : null;
          if (item.id && audioPath && item.status === "completed") restoredAudio.set(item.id, id);
          tx.insert(generations).values({
            id,
            projectId,
            voiceAssetId: mappedVoiceId,
            mode,
            model: item.model || (mode === "design" ? "mimo-v2.5-tts-voicedesign" : mode === "clone" ? "mimo-v2.5-tts-voiceclone" : "mimo-v2.5-tts"),
            status: item.status === "failed" ? "failed" : item.status === "running" ? "failed" : "completed",
            inputJson: JSON.stringify({ ...inputPayload, projectId: projectId || undefined }),
            audioPath,
            format,
            usageJson: item.usage || null,
            error: item.error || null,
            elapsedMs: item.elapsedMs || null,
            durationMs: item.durationMs || null,
            voiceSnapshotJson: JSON.stringify({ id: mappedVoiceId || "mobile", name: item.voiceName || "移动端音色", kind: mode, origin: item.source || "user" }),
            deletedAt: item.deletedAt && item.deletedAt > 0 ? item.deletedAt : null,
            purgeAt: item.purgeAt && item.purgeAt > 0 ? item.purgeAt : null,
            createdAt: item.createdAt || now,
          }).run();
        }
        relinkProjects(tx);
      });
      return { projects: manifest.projects?.length || 0, voices: restoredVoices, generations: manifest.generations?.length || 0 };
    }

    const manifest = parsedManifest as BackupManifest;
    for (const path of manifest.files || []) {
      const saved = await writeRestoredEntry(`files/${path}`, path);
      if (saved) fileMap.set(path, saved);
    }
    db.transaction((tx) => {
      for (const item of manifest.tables.projects || []) { const id = crypto.randomUUID(); projectIds.set(item.id, id); projectDrafts.push({ id, voiceId: item.voiceAssetId, segments: item.segmentsJson }); tx.insert(projects).values({ ...item, id, title: `${item.title} · 恢复`, createdAt: item.createdAt || now, updatedAt: now }).run(); }
      for (const item of manifest.tables.voices || []) {
        if (item.protected) continue;
        const id = crypto.randomUUID(); voiceIds.set(item.id, id); tx.insert(voiceAssets).values({ ...item, id, name: `${item.name} · 恢复`, samplePath: item.samplePath ? fileMap.get(item.samplePath) || null : null, previewAudioPath: item.previewAudioPath ? fileMap.get(item.previewAudioPath) || null : null, protected: false, origin: "user", createdAt: item.createdAt || now, updatedAt: now }).run();
      }
      for (const item of manifest.tables.generations || []) {
        const id = crypto.randomUUID();
        const projectId = item.projectId ? projectIds.get(item.projectId) || null : null;
        const voiceAssetId = item.voiceAssetId ? voiceIds.get(item.voiceAssetId) || item.voiceAssetId : null;
        const audioPath = item.audioPath ? fileMap.get(item.audioPath) || null : null;
        if (audioPath && item.status === "completed") restoredAudio.set(item.id, id);
        const input = parseGenerationInput(item.inputJson);
        const snapshot = item.voiceSnapshotJson ? JSON.parse(item.voiceSnapshotJson) : null;
        tx.insert(generations).values({
          ...item, id, projectId, voiceAssetId, audioPath,
          inputJson: JSON.stringify({
            ...input,
            projectId: projectId || undefined,
            ...(input.mode === "clone" && voiceAssetId ? { voiceAssetId } : {}),
          }),
          voiceSnapshotJson: snapshot ? JSON.stringify({ ...snapshot, id: voiceAssetId || snapshot.id }) : null,
          createdAt: item.createdAt || now,
        }).run();
      }
      relinkProjects(tx);
      for (const item of manifest.tables.consents || []) { const voiceAssetId = voiceIds.get(item.voiceAssetId); if (voiceAssetId) tx.insert(consentRecords).values({ ...item, id: crypto.randomUUID(), voiceAssetId, confirmedAt: item.confirmedAt || now }).run(); }
    });
    return { projects: manifest.tables.projects?.length || 0, voices: voiceIds.size, generations: manifest.tables.generations?.length || 0 };
  } catch (error) {
    await Promise.all(writtenFiles.map((file) => deleteDataFile(file).catch(() => undefined)));
    throw error;
  }
}
