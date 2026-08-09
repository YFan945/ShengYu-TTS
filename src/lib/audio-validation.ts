const MAX_BASE64_BYTES = 10 * 1024 * 1024;

export type AudioKind = { extension: ".mp3" | ".wav"; mime: "audio/mpeg" | "audio/wav" };

export function detectAudioKind(bytes: Uint8Array): AudioKind | null {
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WAVE") {
    return { extension: ".wav", mime: "audio/wav" };
  }
  const hasId3 = bytes.length >= 3 && String.fromCharCode(...bytes.slice(0, 3)) === "ID3";
  const hasFrameSync = bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
  return hasId3 || hasFrameSync ? { extension: ".mp3", mime: "audio/mpeg" } : null;
}

export function validateCloneSample(bytes: Uint8Array): AudioKind {
  if (!bytes.length) throw new Error("音频样本为空");
  if (Math.ceil(bytes.length / 3) * 4 > MAX_BASE64_BYTES) {
    throw new Error("音频转换为 Base64 后不能超过 10 MB");
  }
  const kind = detectAudioKind(bytes);
  if (!kind) throw new Error("仅支持真实的 MP3 或 WAV 音频样本");
  return kind;
}

export function toAudioDataUrl(bytes: Buffer, mime: string): string {
  return `data:${mime};base64,${bytes.toString("base64")}`;
}

