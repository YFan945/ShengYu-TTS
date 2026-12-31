package com.shengyu.voicestudio;

import java.io.ByteArrayOutputStream;
import java.io.IOException;

import de.sciss.jump3r.mp3.BitStream;
import de.sciss.jump3r.mp3.GainAnalysis;
import de.sciss.jump3r.mp3.ID3Tag;
import de.sciss.jump3r.mp3.Lame;
import de.sciss.jump3r.mp3.LameGlobalFlags;
import de.sciss.jump3r.mp3.MPEGMode;
import de.sciss.jump3r.mp3.Presets;
import de.sciss.jump3r.mp3.Quantize;
import de.sciss.jump3r.mp3.QuantizePVT;
import de.sciss.jump3r.mp3.Reservoir;
import de.sciss.jump3r.mp3.Takehiro;
import de.sciss.jump3r.mp3.VBRTag;
import de.sciss.jump3r.mp3.Version;
import de.sciss.jump3r.mpg.Common;
import de.sciss.jump3r.mpg.Interface;
import de.sciss.jump3r.mpg.MPGLib;

final class Mp3Export {
    private Mp3Export() {}

    private static boolean isDirectMonoPcm16(byte[] wav, int sampleRate) {
        if (wav == null || wav.length < 44) return false;
        if (wav[0] != 'R' || wav[1] != 'I' || wav[2] != 'F' || wav[3] != 'F'
            || wav[8] != 'W' || wav[9] != 'A' || wav[10] != 'V' || wav[11] != 'E'
            || wav[36] != 'd' || wav[37] != 'a' || wav[38] != 't' || wav[39] != 'a') return false;
        int audioFormat = (wav[20] & 0xff) | ((wav[21] & 0xff) << 8);
        int channels = (wav[22] & 0xff) | ((wav[23] & 0xff) << 8);
        int rate = (wav[24] & 0xff) | ((wav[25] & 0xff) << 8) | ((wav[26] & 0xff) << 16) | ((wav[27] & 0xff) << 24);
        int bits = (wav[34] & 0xff) | ((wav[35] & 0xff) << 8);
        return audioFormat == 1 && channels == 1 && rate == sampleRate && bits == 16;
    }

    static byte[] encode(byte[] wav, int sampleRate) throws IOException {
        boolean direct = isDirectMonoPcm16(wav, sampleRate);
        short[] samples = direct ? null : WavMerger.parseAndResample(wav, sampleRate);
        int totalSamples = direct ? (wav.length - 44) / 2 : samples.length;
        // Android uses the PCM encoder directly because javax.sound is unavailable.
        Lame lame = new Lame();
        GainAnalysis gain = new GainAnalysis();
        BitStream stream = new BitStream();
        Presets presets = new Presets();
        QuantizePVT tables = new QuantizePVT();
        Quantize quantizer = new Quantize();
        VBRTag vbr = new VBRTag();
        Version version = new Version();
        ID3Tag tags = new ID3Tag();
        Reservoir reservoir = new Reservoir();
        Takehiro takehiro = new Takehiro();
        MPGLib decoder = new MPGLib();
        Interface decoderInterface = new Interface();
        Common decoderCommon = new Common();
        lame.setModules(gain, stream, presets, tables, quantizer, vbr, version, tags, decoder);
        stream.setModules(gain, decoder, version, vbr);
        tags.setModules(stream, version);
        presets.setModules(lame);
        quantizer.setModules(stream, reservoir, tables, takehiro);
        tables.setModules(takehiro, reservoir, lame.enc.psy);
        reservoir.setModules(stream);
        takehiro.setModules(tables);
        vbr.setModules(lame, stream, version);
        decoder.setModules(decoderInterface, decoderCommon);
        decoderInterface.setModules(vbr, decoderCommon);

        LameGlobalFlags flags = lame.lame_init();
        flags.num_channels = 1;
        flags.in_samplerate = sampleRate;
        flags.out_samplerate = sampleRate;
        flags.mode = MPEGMode.MONO;
        flags.brate = 64;
        flags.quality = 3;
        flags.bWriteVbrTag = false;
        flags.write_id3tag_automatic = false;
        try {
            if (lame.lame_init_params(flags) < 0) throw new IOException("无法初始化 MP3 编码。");
            ByteArrayOutputStream result = new ByteArrayOutputStream();
            int[] pcm = new int[1152];
            byte[] encoded = new byte[8640];
            for (int offset = 0; offset < totalSamples; offset += pcm.length) {
                int count = Math.min(pcm.length, totalSamples - offset);
                if (direct) {
                    for (int i = 0; i < count; i++) {
                        int pos = 44 + (offset + i) * 2;
                        short s = (short) ((wav[pos] & 0xff) | (wav[pos + 1] << 8));
                        pcm[i] = s << 16;
                    }
                } else {
                    for (int i = 0; i < count; i++) pcm[i] = samples[offset + i] << 16;
                }
                int length = lame.lame_encode_buffer_int(flags, pcm, pcm, count, encoded, 0, encoded.length);
                if (length < 0) throw new IOException("MP3 编码失败。");
                result.write(encoded, 0, length);
            }
            int tail = lame.lame_encode_flush(flags, encoded, 0, encoded.length);
            if (tail < 0) throw new IOException("无法完成 MP3 编码。");
            result.write(encoded, 0, tail);
            return result.toByteArray();
        } finally {
            lame.lame_close(flags);
        }
    }
}
