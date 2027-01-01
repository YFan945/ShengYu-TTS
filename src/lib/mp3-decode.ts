import { MPEGDecoder } from "mpg123-decoder";
import { pcm16ToWav } from "@/lib/storage";
import { MAX_MERGED_AUDIO_BYTES } from "@/lib/wav-merge";

export async function decodeMp3ToWav(bytes: Buffer): Promise<Buffer> {
  const decoder = new MPEGDecoder({ enableGapless: true });
  try {
    await decoder.ready;
    const decoded = decoder.decode(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    const channels = decoded.channelData;
    const frameCount = decoded.samplesDecoded;
    if (!channels.length || frameCount <= 0 || decoded.sampleRate < 8000 || decoded.sampleRate > 192000) {
      throw new Error("MP3 音频解码失败或内容为空");
    }
    if (frameCount * 2 > MAX_MERGED_AUDIO_BYTES) {
      throw new Error("MP3 解码后的音频超过大小限制");
    }
    const pcm = Buffer.alloc(frameCount * 2);
    for (let i = 0; i < frameCount; i += 1) {
      let sum = 0;
      for (let ch = 0; ch < channels.length; ch += 1) {
        sum += channels[ch][i] ?? 0;
      }
      const clamped = Math.max(-1, Math.min(1, sum / channels.length));
      const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
      pcm.writeInt16LE(Math.max(-32768, Math.min(32767, int16)), i * 2);
    }
    return pcm16ToWav(pcm, decoded.sampleRate);
  } finally {
    decoder.free();
  }
}

export async function mp3DurationMs(bytes: Buffer): Promise<number | null> {
  const decoder = new MPEGDecoder({ enableGapless: true });
  try {
    await decoder.ready;
    const decoded = decoder.decode(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    if (!decoded.sampleRate || decoded.samplesDecoded <= 0) return null;
    return Math.round((decoded.samplesDecoded / decoded.sampleRate) * 1000);
  } catch {
    return null;
  } finally {
    decoder.free();
  }
}
