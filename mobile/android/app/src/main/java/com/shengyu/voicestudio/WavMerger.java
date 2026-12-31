package com.shengyu.voicestudio;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** 将多段 PCM16 WAV 按指定段间静默停顿拼接为单一 24kHz 单声道 WAV。 */
final class WavMerger {
    static final int MAX_MERGED_AUDIO_BYTES = 160 * 1024 * 1024;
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

    static final class Result {
        final byte[] wav;
        final List<Long> startsMs;
        final List<Long> endsMs;
        Result(byte[] wav, List<Long> startsMs, List<Long> endsMs) {
            this.wav = wav;
            this.startsMs = startsMs;
            this.endsMs = endsMs;
        }

        byte[] subtitles(List<String> texts) {
            StringBuilder result = new StringBuilder();
            for (int i = 0; i < texts.size(); i++) {
                String spoken = texts.get(i).trim().replaceFirst("^\\(唱歌\\)", "")
                    .replaceAll("\\[[^\\]\\r\\n]+\\]", "").replaceAll("\\s+", " ").trim();
                result.append(i + 1).append("\r\n")
                    .append(timestamp(startsMs.get(i))).append(" --> ")
                    .append(timestamp(Math.max(startsMs.get(i) + 1, endsMs.get(i)))).append("\r\n")
                    .append(spoken).append("\r\n\r\n");
            }
            return result.toString().getBytes(StandardCharsets.UTF_8);
        }
    }

    private static String timestamp(long ms) {
        return String.format(Locale.ROOT, "%02d:%02d:%02d,%03d",
            ms / 3600000, ms / 60000 % 60, ms / 1000 % 60, ms % 1000);
    }

    private WavMerger() {}

    static Result merge(List<SegmentBytes> items, int targetRate) throws IOException {
        if (items == null || items.isEmpty()) throw new IOException("请至少选择一段音频进行拼接。");
        List<Parsed> parsed = new ArrayList<>();
        int totalSamples = 0;
        for (int i = 0; i < items.size(); i++) {
            SegmentBytes item = items.get(i);
            short[] mono = parseAndResample(item.wavBytes, targetRate);
            normalizeAndFadeSegment(mono, targetRate);
            parsed.add(new Parsed(mono, item.pauseMs));
            if (mono.length > MAX_MERGED_AUDIO_BYTES / 2 - totalSamples) throw new IOException("拼接音频超过大小限制。");
            totalSamples += mono.length;
            if (i < items.size() - 1 && item.pauseMs > 0) {
                totalSamples += Math.round((targetRate * (long) item.pauseMs) / 1000f);
            }
        }

        if (totalSamples > MAX_MERGED_AUDIO_BYTES / 2) throw new IOException("拼接音频超过大小限制。");
        int pcmBytes = totalSamples * 2;
        byte[] wav = new byte[44 + pcmBytes];
        writeWavHeader(wav, pcmBytes, targetRate);
        List<Long> startsMs = new ArrayList<>(), endsMs = new ArrayList<>();
        int cursor = 0;
        for (int i = 0; i < parsed.size(); i++) {
            Parsed part = parsed.get(i);
            parsed.set(i, null);
            startsMs.add(Math.round(cursor * 1000.0 / targetRate));
            for (short s : part.samples) {
                int pos = 44 + cursor * 2;
                wav[pos] = (byte) (s & 0xff);
                wav[pos + 1] = (byte) ((s >>> 8) & 0xff);
                cursor++;
            }
            endsMs.add(Math.round(cursor * 1000.0 / targetRate));
            if (i < parsed.size() - 1 && part.pauseMs > 0) {
                cursor += Math.round((targetRate * (long) part.pauseMs) / 1000f);
            }
        }
        return new Result(wav, startsMs, endsMs);
    }

    /** 与 Web/桌面端一致：RMS 响度均衡（目标约 -16 dBFS，带峰值限幅）+ 8ms 首尾淡变防爆音。 */
    private static void normalizeAndFadeSegment(short[] samples, int sampleRate) {
        if (samples.length == 0) return;
        double sumSq = 0.0;
        int peak = 0;
        for (short s : samples) {
            int abs = Math.abs((int) s);
            if (abs > peak) peak = abs;
            sumSq += (double) s * s;
        }
        double rms = Math.sqrt(sumSq / samples.length);
        double gain = 1.0;
        if (rms > 60.0 && peak > 0) {
            double targetRms = 0.158 * 32767.0;
            gain = Math.min(4.0, targetRms / rms);
            double maxPeak = 0.96 * 32767.0;
            if (peak * gain > maxPeak) gain = maxPeak / peak;
        }
        int fade = Math.min(Math.round(sampleRate * 0.008f), samples.length / 2);
        for (int i = 0; i < samples.length; i++) {
            double env = 1.0;
            if (fade > 0 && i < fade) env = (double) i / fade;
            else if (fade > 0 && i >= samples.length - fade) env = (double) (samples.length - 1 - i) / fade;
            long scaled = Math.round(samples[i] * gain * env);
            samples[i] = (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, scaled));
        }
    }

    static short[] parseAndResample(byte[] bytes, int targetRate) throws IOException {
        if (bytes.length < 44 || bytes[0] != 'R' || bytes[1] != 'I' || bytes[2] != 'F' || bytes[3] != 'F'
            || bytes[8] != 'W' || bytes[9] != 'A' || bytes[10] != 'V' || bytes[11] != 'E') {
            throw new IOException("多段拼接仅支持 WAV 格式片段。");
        }
        int offset = 12, audioFormat = 0, channels = 0, sampleRate = 0, bits = 0, dataOffset = -1, dataSize = 0;
        while (offset + 8 <= bytes.length) {
            int size = leInt(bytes, offset + 4);
            int body = offset + 8;
            if (size < 0 || size > bytes.length - body) throw new IOException("WAV 数据块超出文件范围。");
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
        if (audioFormat != 1 || bits != 16 || channels < 1 || channels > 32 || sampleRate < 8000 || sampleRate > 192000 || dataOffset < 0 || dataSize < channels * 2) {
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
        if (targetLen > MAX_MERGED_AUDIO_BYTES / 2) throw new IOException("重采样后的音频超过大小限制。");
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

    private static void writeWavHeader(byte[] wav, int pcmBytes, int sampleRate) {
        writeAscii(wav, 0, "RIFF");
        putLe32(wav, 4, 36 + pcmBytes);
        writeAscii(wav, 8, "WAVEfmt ");
        putLe32(wav, 16, 16);
        putLe16(wav, 20, 1);
        putLe16(wav, 22, 1);
        putLe32(wav, 24, sampleRate);
        putLe32(wav, 28, sampleRate * 2);
        putLe16(wav, 32, 2);
        putLe16(wav, 34, 16);
        writeAscii(wav, 36, "data");
        putLe32(wav, 40, pcmBytes);
    }

    private static int leShort(byte[] b, int o) { return (b[o] & 0xff) | ((b[o + 1] & 0xff) << 8); }
    private static int leInt(byte[] b, int o) { return (b[o] & 0xff) | ((b[o + 1] & 0xff) << 8) | ((b[o + 2] & 0xff) << 16) | ((b[o + 3] & 0xff) << 24); }
    private static void writeAscii(byte[] dst, int o, String s) { for (int i = 0; i < s.length(); i++) dst[o + i] = (byte) s.charAt(i); }
    private static void putLe16(byte[] dst, int o, int v) { dst[o] = (byte) (v & 0xff); dst[o + 1] = (byte) ((v >>> 8) & 0xff); }
    private static void putLe32(byte[] dst, int o, int v) { dst[o] = (byte) (v & 0xff); dst[o + 1] = (byte) ((v >>> 8) & 0xff); dst[o + 2] = (byte) ((v >>> 16) & 0xff); dst[o + 3] = (byte) ((v >>> 24) & 0xff); }
}
