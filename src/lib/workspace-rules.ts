export const TRASH_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export function trashPurgeAt(deletedAt: number) { return deletedAt + TRASH_RETENTION_MS; }
export const MAX_BACKUP_BYTES = 256 * 1024 * 1024;
export const MAX_BACKUP_FILES = 5000;
export const MAX_BACKUP_MEDIA_BYTES = 100 * 1024 * 1024;
export const MAX_BACKUP_MANIFEST_BYTES = 8 * 1024 * 1024;

export function isSafeBackupPath(value: string) {
  return value.length > 0 && value.length <= 512 && !/[\u0000-\u001f\u007f\\:]/.test(value) &&
    value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

export function isBackupEntry(path: string): boolean {
  return isSafeBackupPath(path) &&
    (path === "manifest.json" || /^(?:files\/)?(?:audio|voices|previews|system-previews)\/[^/]+\.(?:wav|mp3|pcm16)$/i.test(path));
}

export function relinkBackupSegments(raw: string | null, voiceIds: ReadonlyMap<string, string>, audioIds: ReadonlyMap<string, string>) {
  if (!raw) return null;
  try {
    const items: unknown = JSON.parse(raw);
    if (!Array.isArray(items)) return null;
    return JSON.stringify(items.filter((item) => item && typeof item.id === "string" && typeof item.text === "string").map((item) => {
      const segment = { ...item };
      delete segment.audioUri;
      const generationId = audioIds.get(segment.generationId) || null;
      return {
        ...segment,
        voiceAssetId: voiceIds.get(segment.voiceAssetId) || segment.voiceAssetId || "",
        generationId,
        audioUrl: generationId ? "/api/generations/" + generationId + "/audio" : null,
      };
    }));
  } catch {
    return null;
  }
}
