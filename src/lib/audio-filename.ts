export function sanitizeFilenameSegment(value: string, maxLength = 24): string {
  const cleaned = value
    .replace(/\[[^\]]*\]/g, "")
    .replace(/^\(唱歌\)/, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned.slice(0, maxLength).trim();
}

export function buildReadableAudioFilename(input: {
  voiceName?: string | null;
  text?: string | null;
  createdAt?: number | null;
  format?: string | null;
  fallbackId?: string;
}): string {
  const ext = input.format === "mp3" ? "mp3" : "wav";
  const voice = sanitizeFilenameSegment(input.voiceName || "", 16);
  const snippet = sanitizeFilenameSegment(input.text || "", 20);
  const date = new Date(input.createdAt || Date.now());
  const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
  const parts = [voice, snippet, stamp].filter(Boolean);
  const stem = parts.length >= 2 ? parts.join("-") : parts[0] || `shengyu-${(input.fallbackId || "audio").slice(0, 8)}`;
  return `${stem}.${ext}`;
}

export function buildContentDisposition(filename: string, attachment = false): string {
  const mode = attachment ? "attachment" : "inline";
  const asciiFallback = filename.replace(/[^\x20-\x7e]+/g, "_").replace(/["\\]/g, "_") || "shengyu-audio.wav";
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${mode}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
