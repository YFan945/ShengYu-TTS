import { Mp3Encoder } from "@breezystack/lamejs";
import { parseWavToMonoPcm16 } from "@/lib/wav-merge";

export function encodeWavAsMp3(wav: Buffer): Buffer {
  const { samples, sampleRate } = parseWavToMonoPcm16(wav);
  const encoder = new Mp3Encoder(1, sampleRate, 64);
  const frames: Buffer[] = [];
  for (let offset = 0; offset < samples.length; offset += 1152) {
    frames.push(Buffer.from(encoder.encodeBuffer(samples.subarray(offset, offset + 1152))));
  }
  frames.push(Buffer.from(encoder.flush()));
  return Buffer.concat(frames);
}
