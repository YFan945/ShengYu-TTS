import { pcm16ToWav } from "@/lib/storage";

export const MAX_MERGED_AUDIO_BYTES = 160 * 1024 * 1024;

export type ParsedWav = {
  sampleRate: number;
  samples: Int16Array;
};

export function parseWavToMonoPcm16(bytes: Buffer): ParsedWav {
  if (bytes.length < 44 || bytes.subarray(0, 4).toString("ascii") !== "RIFF" || bytes.subarray(8, 12).toString("ascii") !== "WAVE") {
    throw new Error("仅支持拼接 WAV 格式的音频片段");
  }
  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= bytes.length) {
    const chunkId = bytes.subarray(offset, offset + 4).toString("ascii");
    const chunkSize = bytes.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (chunkId === "fmt " && chunkSize >= 16 && bodyStart + 16 <= bytes.length) {
      audioFormat = bytes.readUInt16LE(bodyStart);
      channels = bytes.readUInt16LE(bodyStart + 2);
      sampleRate = bytes.readUInt32LE(bodyStart + 4);
      bitsPerSample = bytes.readUInt16LE(bodyStart + 14);
    } else if (chunkId === "data") {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, bytes.length - bodyStart);
      break;
    }
    if (bodyStart + chunkSize > bytes.length) throw new Error("WAV 数据块超出文件范围");
    offset = bodyStart + chunkSize + (chunkSize & 1);
  }

  if (audioFormat !== 1 || bitsPerSample !== 16 || channels < 1 || channels > 32 || sampleRate < 8000 || sampleRate > 192000 || dataOffset < 0 || dataSize < channels * 2) {
    throw new Error("不支持的 WAV 编码格式（需要 PCM 16-bit）");
  }

  const frameSize = channels * 2;
  const frameCount = Math.floor(dataSize / frameSize);
  const samples = new Int16Array(frameCount);
  for (let i = 0; i < frameCount; i += 1) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch += 1) {
      sum += bytes.readInt16LE(dataOffset + i * frameSize + ch * 2);
    }
    samples[i] = Math.max(-32768, Math.min(32767, Math.round(sum / channels)));
  }
  return { sampleRate, samples };
}

function resampleLinear(samples: Int16Array, fromRate: number, toRate: number): Int16Array {
  if (fromRate === toRate || samples.length === 0) return samples;
  const targetLength = Math.max(1, Math.round((samples.length * toRate) / fromRate));
  if (targetLength * 2 > MAX_MERGED_AUDIO_BYTES) throw new Error("重采样后的音频超过大小限制");
  const output = new Int16Array(targetLength);
  const ratio = fromRate / toRate;
  for (let i = 0; i < targetLength; i += 1) {
    const pos = i * ratio;
    const index = Math.floor(pos);
    const frac = pos - index;
    const s0 = samples[Math.min(index, samples.length - 1)];
    const s1 = samples[Math.min(index + 1, samples.length - 1)];
    output[i] = Math.max(-32768, Math.min(32767, Math.round(s0 + (s1 - s0) * frac)));
  }
  return output;
}

export function concatWavBuffers(items: Array<{ bytes: Buffer; pauseMs?: number }>, targetRate = 24000): Buffer {
  return mixWavSegments(items, targetRate).wav;
}

/**
 * 对单个音频片段执行响度均衡（目标约 -16 dBFS，带峰值限幅防削波）与首尾 8ms 防爆音微淡入淡出。
 */
function normalizeAndFadeSegment(samples: Int16Array, sampleRate: number): Int16Array {
  if (samples.length === 0) return samples;
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const norm = samples[i] / 32768;
    const abs = Math.abs(norm);
    if (abs > peak) peak = abs;
    sumSq += norm * norm;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  let gain = 1;
  if (rms >= 0.005 && peak > 0) {
    const targetRms = 0.16;
    const rawGain = targetRms / rms;
    const maxSafeGain = 0.94 / peak;
    gain = Math.min(maxSafeGain, Math.max(0.45, Math.min(2.8, rawGain)));
  }

  const out = new Int16Array(samples.length);
  const fadeSamples = Math.min(Math.round(sampleRate * 0.008), Math.floor(samples.length / 4));
  for (let i = 0; i < samples.length; i += 1) {
    let env = 1;
    if (fadeSamples > 0) {
      if (i < fadeSamples) env = i / fadeSamples;
      else if (i >= samples.length - fadeSamples) env = (samples.length - 1 - i) / fadeSamples;
    }
    const scaled = Math.round(samples[i] * gain * env);
    out[i] = Math.max(-32768, Math.min(32767, scaled));
  }
  return out;
}

export function mixWavSegments(
  items: Array<{ bytes: Buffer; pauseMs?: number }>,
  targetRate = 24000,
  options: { normalize?: boolean } = {},
) {
  if (!items.length) throw new Error("请至少选择一段音频进行拼接");
  const shouldNormalize = options.normalize !== false;
  const parsed = items.map((item) => {
    const wav = parseWavToMonoPcm16(item.bytes);
    const resampled = resampleLinear(wav.samples, wav.sampleRate, targetRate);
    return {
      samples: shouldNormalize ? normalizeAndFadeSegment(resampled, targetRate) : resampled,
      pauseMs: Math.max(0, Math.min(5000, Math.round(item.pauseMs ?? 0))),
    };
  });

  let totalSamples = 0;
  for (let i = 0; i < parsed.length; i += 1) {
    totalSamples += parsed[i].samples.length;
    if (i < parsed.length - 1 && parsed[i].pauseMs > 0) {
      totalSamples += Math.round((targetRate * parsed[i].pauseMs) / 1000);
    }
  }

  if (totalSamples * 2 > MAX_MERGED_AUDIO_BYTES) throw new Error("拼接音频超过 160 MB");
  const pcm = Buffer.alloc(totalSamples * 2);
  const timeline: Array<{ startMs: number; endMs: number }> = [];
  let cursor = 0;
  for (let i = 0; i < parsed.length; i += 1) {
    const { samples, pauseMs } = parsed[i];
    const startMs = Math.round(cursor * 1000 / targetRate);
    for (let j = 0; j < samples.length; j += 1) {
      pcm.writeInt16LE(samples[j], cursor * 2);
      cursor += 1;
    }
    timeline.push({ startMs, endMs: Math.round(cursor * 1000 / targetRate) });
    if (i < parsed.length - 1 && pauseMs > 0) {
      cursor += Math.round((targetRate * pauseMs) / 1000);
    }
  }
  return { wav: pcm16ToWav(pcm, targetRate), timeline };
}
