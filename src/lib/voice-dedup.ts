import { createHash } from "node:crypto";

export function normalizeVoiceText(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ");
}

export function cloneVoiceSignature(
  bytes: Uint8Array,
  fields: { name: string; description: string; previewText: string },
): string {
  const metadata = [fields.name, fields.description, fields.previewText]
    .map(normalizeVoiceText)
    .join("\u0000");
  return createHash("sha256").update(bytes).update("\u0000").update(metadata).digest("hex");
}
