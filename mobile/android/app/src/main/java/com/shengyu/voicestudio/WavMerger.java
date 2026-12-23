package com.shengyu.voicestudio;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** 将多段 PCM16 WAV 按指定段间静默停顿拼接为单一 24kHz 单声道 WAV。 */
final class WavMerger {
    static final class SegmentBytes {
        final byte[] wavBytes;
        final int pauseMs;
        SegmentBytes(byte[] wavBytes, int pauseMs) {
            this.wavBytes = wavBytes;
            this.pauseMs = Math.max(0, Math.min(5000, pauseMs));
        }
    }

    private static final class Parsed {
        final short[] samples;
        final int pauseMs;
        Parsed(short[] samples, int pauseMs) { this.samples = samples; this.pauseMs = pauseMs; }
    }

    private WavMerger() {}

    static byte[] merge(List<SegmentBytes> items, int targetRate) throws IOException {
        if (items == null || items.isEmpty()) throw new IOException("请至少选择一段音频进行拼接。");
        List<Parsed> parsed = new ArrayList<>();
        int totalSamples = 0;
        for (int i = 0; i < items.size(); i++) {
            SegmentBytes item = items.get(i);
            short[] mono = parseAndResample(item.wavBytes, targetRate);
            parsed.add(new Parsed(mono, item.pauseMs));
            totalSamples += mono.length;
            if (i < items.size() - 1 && item.pauseMs > 0) {
                totalSamples += Math.round((targetRate * (long) item.pauseMs) / 1000f);
            }
        }

        byte[] pcm = new byte[totalSamples * 2];
        int cursor = 0;
        for (int i = 0; i < parsed.size(); i++) {
            Parsed part = parsed.get(i);
            for (short s : part.samples) {
                pcm[cursor * 2] = (byte) (s & 0xff);
                pcm[cursor * 2 + 1] = (byte) ((s >>> 8) & 0xff);
                cursor++;
            }
            if (i < parsed.size() - 1 && part.pauseMs > 0) {
                cursor += Math.round((targetRate * (long) part.pauseMs) / 1000f);
            }
        }
        return wrapWav(pcm, targetRate);
    }

    private static short[] parseAndResample(byte[] bytes, int targetRate) throws IOException {
        if (bytes.length < 44 || bytes[0] != 'R' || bytes[1] != 'I' || bytes[2] != 'F' || bytes[3] != 'F'
            || bytes[8] != 'W' || bytes[9] != 'A' || bytes[10] != 'V' || bytes[11] != 'E') {
            throw new IOException("多段拼接仅支持 WAV 格式片段。");
        }
        int offset = 12, audioFormat = 0, channels = 0, sampleRate = 0, bits = 0, dataOffset = -1, dataSize = 0;
        while (offset + 8 <= bytes.length) {
            int size = leInt(bytes, offset + 4);
            int body = offset + 8;
            if (bytes[offset] == 'f' && bytes[offset + 1] == 'm' && bytes[offset + 2] == 't' && bytes[offset + 3] == ' ' && size >= 16 && body + 16 <= bytes.length) {
                audioFormat = leShort(bytes, body);
                channels = leShort(bytes, body + 2);
                sampleRate = leInt(bytes, body + 4);
                bits = leShort(bytes, body + 14);
            } else if (bytes[offset] == 'd' && bytes[offset + 1] == 'a' && bytes[offset + 2] == 't' && bytes[offset + 3] == 'a') {
                dataOffset = body;
                dataSize = Math.min(size, bytes.length - body);
                break;
            }
            offset = body + size + (size & 1);
        }
        if (audioFormat != 1 || bits != 16 || channels < 1 || sampleRate < 1 || dataOffset < 0) {
            throw new IOException("不支持的 WAV 编码格式（需要 PCM 16-bit）。");
        }
        int frameSize = channels * 2;
        int frames = dataSize / frameSize;
        short[] mono = new short[frames];
        for (int i = 0; i < frames; i++) {
            int sum = 0;
            for (int ch = 0; ch < channels; ch++) {
                int pos = dataOffset + i * frameSize + ch * 2;
                sum += (short) ((bytes[pos] & 0xff) | (bytes[pos + 1] << 8));
            }
            mono[i] = (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, sum / channels));
        }
        if (sampleRate == targetRate || mono.length == 0) return mono;
        int targetLen = Math.max(1, Math.round((mono.length * (float) targetRate) / sampleRate));
        short[] resampled = new short[targetLen];
        float ratio = (float) sampleRate / targetRate;
        for (int i = 0; i < targetLen; i++) {
            float pos = i * ratio;
            int idx = (int) pos;
            float frac = pos - idx;
            short s0 = mono[Math.min(idx, mono.length - 1)];
            short s1 = mono[Math.min(idx + 1, mono.length - 1)];
            resampled[i] = (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, Math.round(s0 + (s1 - s0) * frac)));
        }
        return resampled;
    }

    private static byte[] wrapWav(byte[] pcm, int sampleRate) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(44 + pcm.length);
        out.write("RIFF".getBytes(StandardCharsets.US_ASCII));
        writeLe32(out, 36 + pcm.length);
        out.write("WAVEfmt ".getBytes(StandardCharsets.US_ASCII));
        writeLe32(out, 16);
        writeLe16(out, 1);
        writeLe16(out, 1);
        writeLe32(out, sampleRate);
        writeLe32(out, sampleRate * 2);
        writeLe16(out, 2);
        writeLe16(out, 16);
        out.write("data".getBytes(StandardCharsets.US_ASCII));
        writeLe32(out, pcm.length);
        out.write(pcm);
        return out.toByteArray();
    }

    private static int leShort(byte[] b, int o) { return (b[o] & 0xff) | ((b[o + 1] & 0xff) << 8); }
    private static int leInt(byte[] b, int o) { return (b[o] & 0xff) | ((b[o + 1] & 0xff) << 8) | ((b[o + 2] & 0xff) << 16) | ((b[o + 3] & 0xff) << 24); }
    private static void writeLe16(ByteArrayOutputStream out, int v) { out.write(v & 0xff); out.write((v >>> 8) & 0xff); }
    private static void writeLe32(ByteArrayOutputStream out, int v) { out.write(v & 0xff); out.write((v >>> 8) & 0xff); out.write((v >>> 16) & 0xff); out.write((v >>> 24) & 0xff); }
}
