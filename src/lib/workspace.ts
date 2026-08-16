import "server-only";
import { and, eq, isNotNull, lt } from "drizzle-orm";
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { strFromU8, strToU8, unzip, zip } from "fflate";
import { db } from "@/lib/db";
import { consentRecords, generations, projects, voiceAssets } from "@/lib/db/schema";
import { DATA_ROOT, deleteDataFile, readDataFile, resolveDataPath } from "@/lib/storage";
import { isSafeBackupPath } from "@/lib/workspace-rules";

type BackupManifest = { version: 1; createdAt: number; tables: { projects: Array<typeof projects.$inferSelect>; voices: Array<typeof voiceAssets.$inferSelect>; generations: Array<typeof generations.$inferSelect>; consents: Array<typeof consentRecords.$inferSelect> }; files: string[] };

async function dirSize(path: string): Promise<number> {
  try { const info = await stat(path); if (info.isFile()) return info.size; const entries = await readdir(path, { withFileTypes: true }); let total = 0; for (const entry of entries) { const target = join(path, entry.name); total += entry.isDirectory() ? await dirSize(target) : (await stat(target)).size; } return total; } catch { return 0; }
}

export async function workspaceStats() {
  const [projectRows, voiceRows, generationRows] = await Promise.all([db.select().from(projects), db.select().from(voiceAssets), db.select().from(generations)]);
  const trash = generationRows.filter((row) => row.deletedAt);
  let trashBytes = 0; for (const row of trash) if (row.audioPath) trashBytes += await dirSize(resolveDataPath(row.audioPath));
  const databaseBytes = await dirSize(join(DATA_ROOT, "mimo-studio.db")) + await dirSize(join(DATA_ROOT, "mimo-studio.db-wal")) + await dirSize(join(DATA_ROOT, "mimo-studio.db-shm"));
  let lastBackupAt: number | null = null; try { lastBackupAt = (await stat(join(DATA_ROOT, ".last-backup"))).mtimeMs; } catch { /* no backup yet */ }
  return {
    dataRoot: DATA_ROOT, counts: { projects: projectRows.length, voices: voiceRows.length, generations: generationRows.length - trash.length, trash: trash.length },
    lastBackupAt,
    bytes: { database: databaseBytes, audio: await dirSize(join(DATA_ROOT, "audio")), voices: await dirSize(join(DATA_ROOT, "voices")), previews: await dirSize(join(DATA_ROOT, "previews")), backups: await dirSize(join(DATA_ROOT, "backups")), trash: trashBytes },
  };
}

export async function purgeExpired() {
  const rows = await db.select().from(generations).where(and(isNotNull(generations.purgeAt), lt(generations.purgeAt, Date.now())));
  await Promise.all(rows.map((row) => deleteDataFile(row.audioPath)));
  for (const row of rows) await db.delete(generations).where(eq(generations.id, row.id));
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
  const manifest = JSON.parse(strFromU8(raw)) as BackupManifest;
  if (manifest.version !== 1 || !manifest.tables) throw new Error("不支持的备份版本");
  const idMap = new Map<string, string>(); const fileMap = new Map<string, string>(); const stamp = Date.now();
  for (const path of manifest.files || []) {
    if (!isSafeBackupPath(path)) throw new Error("备份文件路径无效");
    const content = entries[`files/${path}`]; if (!content) continue;
    if (content.byteLength > 100 * 1024 * 1024) throw new Error("备份内单个文件超过 100 MB");
    const target = `restored/${stamp}-${crypto.randomUUID()}-${basename(path)}`;
    const absolute = resolveDataPath(target); await mkdir(dirname(absolute), { recursive: true }); await writeFile(absolute, content); fileMap.set(path, target);
  }
  const now = Date.now();
  db.transaction((tx) => {
    for (const item of manifest.tables.projects || []) { const id = crypto.randomUUID(); idMap.set(item.id, id); tx.insert(projects).values({ ...item, id, title: `${item.title} · 恢复`, createdAt: now, updatedAt: now }).run(); }
    for (const item of manifest.tables.voices || []) {
      if (item.protected) continue;
      const id = crypto.randomUUID(); idMap.set(item.id, id); tx.insert(voiceAssets).values({ ...item, id, name: `${item.name} · 恢复`, samplePath: item.samplePath ? fileMap.get(item.samplePath) || null : null, previewAudioPath: item.previewAudioPath ? fileMap.get(item.previewAudioPath) || null : null, protected: false, origin: "user", createdAt: now, updatedAt: now }).run();
    }
    for (const item of manifest.tables.generations || []) { const id = crypto.randomUUID(); idMap.set(item.id, id); tx.insert(generations).values({ ...item, id, projectId: item.projectId ? idMap.get(item.projectId) || null : null, voiceAssetId: item.voiceAssetId ? idMap.get(item.voiceAssetId) || item.voiceAssetId : null, audioPath: item.audioPath ? fileMap.get(item.audioPath) || null : null, createdAt: now }).run(); }
    for (const item of manifest.tables.consents || []) { const voiceAssetId = idMap.get(item.voiceAssetId); if (voiceAssetId) tx.insert(consentRecords).values({ ...item, id: crypto.randomUUID(), voiceAssetId, confirmedAt: now }).run(); }
  });
  return { projects: manifest.tables.projects?.length || 0, voices: [...idMap.keys()].filter((id) => manifest.tables.voices?.some((v) => v.id === id)).length, generations: manifest.tables.generations?.length || 0 };
}
