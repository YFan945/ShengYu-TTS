import "server-only";

import { access, lstat, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve, sep } from "node:path";

export const DATA_ROOT = resolve(/*turbopackIgnore: true*/ process.env.SHENGYU_DATA_DIR || join(process.cwd(), "data"));
const AUDIO_ROOT = join(DATA_ROOT, "audio");
const VOICE_ROOT = join(DATA_ROOT, "voices");
const PREVIEW_ROOT = join(DATA_ROOT, "previews");

export function resolveDataPath(relativePath: string): string {
  const absolute = resolve(DATA_ROOT, relativePath);
  const rootPrefix = DATA_ROOT.endsWith(sep) ? DATA_ROOT : `${DATA_ROOT}${sep}`;
  if (absolute !== DATA_ROOT && !absolute.startsWith(rootPrefix)) {
    throw new Error("文件路径超出数据目录");
  }
  return absolute;
}

export async function saveGeneratedAudio(id: string, bytes: Buffer, format: string): Promise<string> {
  const extension = format === "pcm16" ? "wav" : format;
  const absolute = join(AUDIO_ROOT, `${id}.${extension}`);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, bytes);
  return relative(DATA_ROOT, absolute).replaceAll("\\", "/");
}

export async function saveVoiceSample(id: string, fileName: string, bytes: Buffer): Promise<string> {
  const extension = extname(fileName).toLowerCase();
  const absolute = join(VOICE_ROOT, `${id}${extension}`);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, bytes, { flag: "wx" });
  return relative(DATA_ROOT, absolute).replaceAll("\\", "/");
}

export async function saveVoicePreview(id: string, bytes: Buffer): Promise<string> {
  const absolute = join(PREVIEW_ROOT, `${id}-${crypto.randomUUID()}.wav`);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, bytes, { flag: "wx" });
  return relative(DATA_ROOT, absolute).replaceAll("\\", "/");
}

export function wavDurationMs(bytes: Buffer): number | null {
  if (bytes.length < 44 || bytes.subarray(0, 4).toString("ascii") !== "RIFF" || bytes.subarray(8, 12).toString("ascii") !== "WAVE") {
    return null;
  }
  let offset = 12;
  let bytesPerSecond = 0;
  let dataSize = -1;
  while (offset + 8 <= bytes.length) {
    const chunkId = bytes.subarray(offset, offset + 4).toString("ascii");
    const chunkSize = bytes.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (chunkId === "fmt " && chunkSize >= 16 && bodyStart + 16 <= bytes.length) {
      const channels = bytes.readUInt16LE(bodyStart + 2);
      const rate = bytes.readUInt32LE(bodyStart + 4);
      const bits = bytes.readUInt16LE(bodyStart + 14);
      bytesPerSecond = rate * channels * (bits / 8);
    } else if (chunkId === "data") {
      dataSize = Math.min(chunkSize, Math.max(0, bytes.length - bodyStart));
      break;
    }
    if (bodyStart + chunkSize > bytes.length) break;
    offset = bodyStart + chunkSize + (chunkSize & 1);
  }
  return bytesPerSecond > 0 && dataSize >= 0 ? Math.round((dataSize / bytesPerSecond) * 1000) : null;
}

export async function readDataFile(relativePath: string): Promise<Buffer> {
  const absolute = resolveDataPath(relativePath);
  const info = await lstat(/*turbopackIgnore: true*/ absolute);
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new Error("拒绝读取非普通文件或符号链接");
  }
  return readFile(/*turbopackIgnore: true*/ absolute);
}

export async function dataFileExists(relativePath: string | null): Promise<boolean> {
  if (!relativePath) return false;
  try {
    await access(resolveDataPath(relativePath));
    return true;
  } catch {
    return false;
  }
}

export async function deleteDataFile(relativePath: string | null): Promise<void> {
  if (!relativePath) return;
  try {
    const absolute = resolveDataPath(relativePath);
    const info = await lstat(/*turbopackIgnore: true*/ absolute);
    if (info.isSymbolicLink()) return;
    await unlink(/*turbopackIgnore: true*/ absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export function pcm16ToWav(pcm: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function audioContentType(format: string): string {
  return format === "mp3" ? "audio/mpeg" : "audio/wav";
}
