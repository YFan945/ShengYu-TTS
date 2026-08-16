import "server-only";

import { access, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve, sep } from "node:path";

export const DATA_ROOT = resolve(/*turbopackIgnore: true*/ process.env.SHENGYU_DATA_DIR || join(process.cwd(), "data"));
const AUDIO_ROOT = join(DATA_ROOT, "audio");
const VOICE_ROOT = join(DATA_ROOT, "voices");
const PREVIEW_ROOT = join(DATA_ROOT, "previews");

export function resolveDataPath(relativePath: string): string {
  const absolute = resolve(DATA_ROOT, relativePath);
  if (absolute !== DATA_ROOT && !absolute.startsWith(`${DATA_ROOT}${sep}`)) {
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
  const absolute = join(PREVIEW_ROOT, `${id}.wav`);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, bytes);
  return relative(DATA_ROOT, absolute).replaceAll("\\", "/");
}

export function wavDurationMs(bytes: Buffer): number | null {
  if (bytes.length < 44 || bytes.subarray(0, 4).toString() !== "RIFF") return null;
  const rate = bytes.readUInt32LE(24); const channels = bytes.readUInt16LE(22); const bits = bytes.readUInt16LE(34);
  const dataSize = bytes.readUInt32LE(40); const bytesPerSecond = rate * channels * (bits / 8);
  return bytesPerSecond ? Math.round(dataSize / bytesPerSecond * 1000) : null;
}

export async function readDataFile(relativePath: string): Promise<Buffer> {
  return readFile(/*turbopackIgnore: true*/ resolveDataPath(relativePath));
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
    await unlink(resolveDataPath(relativePath));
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
