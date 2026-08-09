export const TRASH_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export function trashPurgeAt(deletedAt: number) { return deletedAt + TRASH_RETENTION_MS; }
export function isSafeBackupPath(value: string) {
  return Boolean(value) && !value.includes("..") && !value.startsWith("/") && !value.startsWith("\\") && !/^[A-Za-z]:/.test(value);
}
