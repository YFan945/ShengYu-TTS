package com.shengyu.voicestudio;

import android.content.Context;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** 与 Web Audio 版本一致：解码、取第一声道、裁剪首尾静音并输出 PCM16 WAV。 */
final class AudioNormalizer {
    private static final int MAX_SOURCE_BYTES = 24 * 1024 * 1024;
    private static final int MAX_DECODED_PCM_BYTES = 16 * 1024 * 1024;
    static final class Result {
        final Uri uri;
        final long durationMs;
        final long bytes;
        Result(Uri uri,long durationMs,long bytes){this.uri=uri;this.durationMs=durationMs;this.bytes=bytes;}
    }

    static Result normalize(Context context,Uri source,File target)throws Exception{
        Decoded decoded=decode(context,source);
        byte[] trimmed=trim(decoded.pcm16,decoded.sampleRate);
        if(trimmed.length==0)throw new IOException("音频样本没有检测到可用声音。");
        byte[] wav=wav(trimmed,decoded.sampleRate);
        try(FileOutputStream output=new FileOutputStream(target)){output.write(wav);}
        return new Result(Uri.fromFile(target),trimmed.length*1000L/(decoded.sampleRate*2L),wav.length);
    }

    private static Decoded decode(Context context,Uri source)throws Exception{
        byte[] sourceBytes=readAll(context,source);Decoded wav=decodePcmWav(sourceBytes);if(wav!=null)return wav;
        MediaExtractor extractor=new MediaExtractor();MediaCodec codec=null;
        try{
            extractor.setDataSource(context,source,null);MediaFormat input=null;String mime=null;
            for(int i=0;i<extractor.getTrackCount();i++){MediaFormat candidate=extractor.getTrackFormat(i);String value=candidate.getString(MediaFormat.KEY_MIME);if(value!=null&&value.startsWith("audio/")){extractor.selectTrack(i);input=candidate;mime=value;break;}}
            if(input==null||mime==null)throw new IOException("无法解析音频样本。");
            codec=MediaCodec.createDecoderByType(mime);codec.configure(input,null,null,0);codec.start();
            int sampleRate=input.containsKey(MediaFormat.KEY_SAMPLE_RATE)?input.getInteger(MediaFormat.KEY_SAMPLE_RATE):16000;
            int channels=input.containsKey(MediaFormat.KEY_CHANNEL_COUNT)?input.getInteger(MediaFormat.KEY_CHANNEL_COUNT):1;
            int encoding=AudioFormat.ENCODING_PCM_16BIT;ByteArrayOutputStream mono=new ByteArrayOutputStream();MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();boolean inputDone=false,outputDone=false;int iterations=0;
            while(!outputDone){
                if(++iterations>200000)throw new IOException("音频解码超时，请更换样本重试。");
                if(!inputDone){int index=codec.dequeueInputBuffer(10000);if(index>=0){ByteBuffer buffer=codec.getInputBuffer(index);if(buffer==null)continue;int size=extractor.readSampleData(buffer,0);if(size<0){codec.queueInputBuffer(index,0,0,0,MediaCodec.BUFFER_FLAG_END_OF_STREAM);inputDone=true;}else{codec.queueInputBuffer(index,0,size,extractor.getSampleTime(),0);extractor.advance();}}}
                int out=codec.dequeueOutputBuffer(info,10000);
                if(out==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){MediaFormat format=codec.getOutputFormat();if(format.containsKey(MediaFormat.KEY_SAMPLE_RATE))sampleRate=format.getInteger(MediaFormat.KEY_SAMPLE_RATE);if(format.containsKey(MediaFormat.KEY_CHANNEL_COUNT))channels=format.getInteger(MediaFormat.KEY_CHANNEL_COUNT);if(format.containsKey(MediaFormat.KEY_PCM_ENCODING))encoding=format.getInteger(MediaFormat.KEY_PCM_ENCODING);}
                else if(out>=0){ByteBuffer buffer=codec.getOutputBuffer(out);if(buffer!=null&&info.size>0){buffer.position(info.offset);buffer.limit(info.offset+info.size);appendMono(buffer,channels,encoding,mono);if(mono.size()>MAX_DECODED_PCM_BYTES)throw new IOException("音频样本过长，请裁剪为 30 秒以内。");}outputDone=(info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;codec.releaseOutputBuffer(out,false);}
            }
            if(sampleRate<1||sampleRate>192000)throw new IOException("无法解析音频采样率。");
            return new Decoded(mono.toByteArray(),sampleRate);
        }finally{if(codec!=null){try{codec.stop();}catch(Exception ignored){}codec.release();}extractor.release();}
    }

    private static byte[] readAll(Context context,Uri source)throws IOException{try(InputStream input=context.getContentResolver().openInputStream(source);ByteArrayOutputStream output=new ByteArrayOutputStream()){if(input==null)throw new IOException("无法读取音频样本。");byte[] buffer=new byte[8192];int count;long total=0;while((count=input.read(buffer))!=-1){total+=count;if(total>MAX_SOURCE_BYTES)throw new IOException("音频样本文件过大，请选择更短的音频。");output.write(buffer,0,count);}return output.toByteArray();}}
    private static Decoded decodePcmWav(byte[] bytes)throws IOException{
        if(bytes.length<44||bytes[0]!='R'||bytes[1]!='I'||bytes[2]!='F'||bytes[3]!='F'||bytes[8]!='W'||bytes[9]!='A'||bytes[10]!='V'||bytes[11]!='E')return null;
        int offset=12,format=0,channels=0,sampleRate=0,bits=0,dataOffset=-1,dataSize=0;
        while(offset+8<=bytes.length){
            int size=leInt(bytes,offset+4);
            int body=offset+8;
            if(size<0||size>bytes.length-body)return null;
            if(bytes[offset]=='f'&&bytes[offset+1]=='m'&&bytes[offset+2]=='t'&&bytes[offset+3]==' '&&size>=16&&body+16<=bytes.length){format=leShort(bytes,body);channels=leShort(bytes,body+2);sampleRate=leInt(bytes,body+4);bits=leShort(bytes,body+14);}
            else if(bytes[offset]=='d'&&bytes[offset+1]=='a'&&bytes[offset+2]=='t'&&bytes[offset+3]=='a'){dataOffset=body;dataSize=Math.min(size,bytes.length-dataOffset);break;}
            offset=body+size+(size&1);
        }
        if(format!=1||channels<1||channels>32||sampleRate<1||bits!=16||dataOffset<0||dataSize<0)return null;
        int frames=dataSize/(channels*2);
        if(frames*2L>MAX_DECODED_PCM_BYTES)throw new IOException("音频样本过长，请裁剪为 30 秒以内。");
        byte[] mono=new byte[frames*2];
        for(int frame=0;frame<frames;frame++){
            int sum=0;
            for(int ch=0;ch<channels;ch++){int from=dataOffset+(frame*channels+ch)*2;sum+=(short)((bytes[from]&255)|(bytes[from+1]<<8));}
            short mixed=(short)Math.max(Short.MIN_VALUE,Math.min(Short.MAX_VALUE,sum/channels));
            mono[frame*2]=(byte)(mixed&255);mono[frame*2+1]=(byte)((mixed>>>8)&255);
        }
        return new Decoded(mono,sampleRate);
    }
    private static int leShort(byte[] bytes,int offset){return(bytes[offset]&255)|((bytes[offset+1]&255)<<8);}
    private static int leInt(byte[] bytes,int offset){return(bytes[offset]&255)|((bytes[offset+1]&255)<<8)|((bytes[offset+2]&255)<<16)|((bytes[offset+3]&255)<<24);}

    private static void appendMono(ByteBuffer source,int channels,int encoding,ByteArrayOutputStream output){
        source.order(ByteOrder.nativeOrder());channels=Math.max(1,channels);
        if(encoding==AudioFormat.ENCODING_PCM_FLOAT){
            while(source.remaining()>=channels*4){
                float sum=0f;for(int c=0;c<channels;c++)sum+=source.getFloat();
                float mixed=sum/channels;
                writeShort(output,(short)(Math.max(-1f,Math.min(1f,mixed))*32767f));
            }
        } else {
            while(source.remaining()>=channels*2){
                int sum=0;for(int c=0;c<channels;c++)sum+=source.getShort();
                writeShort(output,(short)Math.max(Short.MIN_VALUE,Math.min(Short.MAX_VALUE,sum/channels)));
            }
        }
    }

    private static byte[] trim(byte[] pcm,int sampleRate){int samples=pcm.length/2,start=0,end=samples,threshold=(int)(32767*0.008);while(start<end&&Math.abs(readShort(pcm,start))<threshold)start++;while(end>start&&Math.abs(readShort(pcm,end-1))<threshold)end--;int padding=(int)(sampleRate*0.08);start=Math.max(0,start-padding);end=Math.min(samples,end+padding);byte[] out=new byte[Math.max(0,end-start)*2];System.arraycopy(pcm,start*2,out,0,out.length);return out;}
    private static short readShort(byte[] value,int sample){int offset=sample*2;return(short)((value[offset]&255)|(value[offset+1]<<8));}
    private static void writeShort(ByteArrayOutputStream output,short value){output.write(value&255);output.write((value>>>8)&255);}

    private static byte[] wav(byte[] pcm,int sampleRate)throws IOException{ByteArrayOutputStream out=new ByteArrayOutputStream(44+pcm.length);writeAscii(out,"RIFF");writeInt(out,36+pcm.length);writeAscii(out,"WAVEfmt ");writeInt(out,16);writeShort(out,(short)1);writeShort(out,(short)1);writeInt(out,sampleRate);writeInt(out,sampleRate*2);writeShort(out,(short)2);writeShort(out,(short)16);writeAscii(out,"data");writeInt(out,pcm.length);out.write(pcm);return out.toByteArray();}
    private static void writeAscii(ByteArrayOutputStream out,String value){for(int i=0;i<value.length();i++)out.write(value.charAt(i));}
    private static void writeInt(ByteArrayOutputStream out,int value){out.write(value&255);out.write((value>>>8)&255);out.write((value>>>16)&255);out.write((value>>>24)&255);}

    private static final class Decoded{final byte[] pcm16;final int sampleRate;Decoded(byte[] pcm16,int sampleRate){this.pcm16=pcm16;this.sampleRate=sampleRate;}}
}
