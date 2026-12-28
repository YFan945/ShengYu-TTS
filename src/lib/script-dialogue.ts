import type { ScriptSegment } from "@/lib/types";

export function parseDialogue(script: string) {
  const parts: Array<{ role?: string; text: string }> = [];
  for (const rawLine of script.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^([^:：\n]{1,24})[:：]\s*(.+)$/.exec(line);
    // Keep URLs as text.
    if (match && !match[2].startsWith("//")) {
      parts.push({ role: match[1].trim(), text: match[2].trim() });
    } else {
      parts.push({ text: line });
    }
  }
  return parts;
}

export function applyRoleTemplate(segments: ScriptSegment[], role: string, voiceAssetId: string, direction: string) {
  return segments.map((segment) => segment.role === role &&
    (segment.voiceAssetId !== voiceAssetId || segment.direction !== direction)
    ? { ...segment, voiceAssetId, direction, generationId: null, audioUrl: null }
    : segment);
}
