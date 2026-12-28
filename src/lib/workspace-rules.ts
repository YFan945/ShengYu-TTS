export const TRASH_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export function trashPurgeAt(deletedAt: number) { return deletedAt + TRASH_RETENTION_MS; }
export function isSafeBackupPath(value: string) {
  return Boolean(value) && !value.includes("..") && !value.startsWith("/") && !value.startsWith("\\") && !/^[A-Za-z]:/.test(value);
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
