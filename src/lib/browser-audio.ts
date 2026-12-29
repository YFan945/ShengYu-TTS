export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  const frames = channels[0]?.length || 0;
  const buffer = new ArrayBuffer(44 + frames * 2);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => [...text].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  write(0, "RIFF"); view.setUint32(4, 36 + frames * 2, true); write(8, "WAVE"); write(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); write(36, "data"); view.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i += 1) {
    const clamped = Math.max(-1, Math.min(1, channels[0][i]));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, int16)), true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export async function normalizeAudioFile(file: File): Promise<{ file: File; duration: number }> {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    const channelCount = decoded.numberOfChannels;
    let source: Float32Array;
    if (channelCount <= 1) {
      source = decoded.getChannelData(0);
    } else {
      // 多声道混音为单声道，避免只取左声道导致单边人声丢失。
      source = new Float32Array(decoded.length);
      for (let ch = 0; ch < channelCount; ch += 1) {
        const channel = decoded.getChannelData(ch);
        for (let i = 0; i < decoded.length; i += 1) source[i] += channel[i] / channelCount;
      }
    }
    const threshold = 0.008;
    let start = 0;
    let end = source.length;
    while (start < end && Math.abs(source[start]) < threshold) start += 1;
    while (end > start && Math.abs(source[end - 1]) < threshold) end -= 1;
    if (start >= end) {
      throw new Error("未检测到有效人声，请检查录音音量或更换音频样本");
    }
    const padding = Math.floor(decoded.sampleRate * 0.08);
    start = Math.max(0, start - padding);
    end = Math.min(source.length, end + padding);
    const trimmed = source.slice(start, end);
    const blob = encodeWav([trimmed], decoded.sampleRate);
    return { file: new File([blob], file.name.replace(/\.[^.]+$/, "") + ".wav", { type: "audio/wav" }), duration: trimmed.length / decoded.sampleRate };
  } finally {
    await context.close();
  }
}

let activeMedia: HTMLMediaElement | null = null;
let activeStop: (() => void | Promise<void>) | null = null;

export function handleMediaPlay(media: HTMLMediaElement) {
  if (activeMedia && activeMedia !== media) {
    activeMedia.pause();
    activeMedia.currentTime = 0;
  }
  if (activeStop) {
    const stop = activeStop;
    activeStop = null;
    void stop();
  }
  activeMedia = media;
}

export async function playExclusiveAudio(media: HTMLMediaElement) {
  handleMediaPlay(media);
  await media.play();
}

export async function claimExclusiveAudio(stop: () => void | Promise<void>) {
  await stopActiveAudio();
  activeStop = stop;
}

export async function stopActiveAudio() {
  if (activeMedia) {
    activeMedia.pause();
    activeMedia.currentTime = 0;
    activeMedia = null;
  }
  if (activeStop) {
    const stop = activeStop;
    activeStop = null;
    await stop();
  }
}

export type PcmPlaybackState = {
  context?: AudioContext;
  nextTime: number;
  carryByte?: number | null;
};

export function playPcm16Chunk(base64: string, state: PcmPlaybackState) {
  const context = state.context || new AudioContext({ sampleRate: 24000 });
  state.context = context;
  if (context.state === "suspended") void context.resume();

  const raw = atob(base64);
  const hasCarry = state.carryByte !== undefined && state.carryByte !== null;
  const totalBytes = raw.length + (hasCarry ? 1 : 0);
  const sampleCount = Math.floor(totalBytes / 2);
  if (!sampleCount) {
    if (totalBytes === 1) state.carryByte = hasCarry ? state.carryByte : raw.charCodeAt(0);
    return;
  }

  const samples = new Float32Array(sampleCount);
  let byteIndex = 0;
  const readByte = () => {
    if (hasCarry && byteIndex === 0) {
      byteIndex = 1;
      return state.carryByte as number;
    }
    const rawOffset = hasCarry ? byteIndex - 1 : byteIndex;
    byteIndex += 1;
    return raw.charCodeAt(rawOffset);
  };
  for (let i = 0; i < sampleCount; i += 1) {
    const low = readByte();
    const high = readByte();
    const signed = (high << 8) | low;
    samples[i] = (signed > 32767 ? signed - 65536 : signed) / 32768;
  }
  state.carryByte = totalBytes % 2 === 1 ? raw.charCodeAt(raw.length - 1) : null;

  const audioBuffer = context.createBuffer(1, samples.length, 24000);
  audioBuffer.copyToChannel(samples, 0);
  const source = context.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(context.destination);
  state.nextTime = Math.max(state.nextTime, context.currentTime + 0.03);
  source.start(state.nextTime);
  state.nextTime += audioBuffer.duration;
}

export function remainingPcmPlaybackMs(state: PcmPlaybackState): number {
  if (!state.context || state.context.state === "closed") return 0;
  return Math.max(0, Math.ceil((state.nextTime - state.context.currentTime) * 1000));
}

export async function stopPcmPlayback(state: PcmPlaybackState) {
  const context = state.context;
  state.context = undefined;
  state.nextTime = 0;
  state.carryByte = null;
  if (context && context.state !== "closed") await context.close();
}
