package com.shengyu.voicestudio;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;

import java.io.File;
import java.io.FileOutputStream;
import java.io.RandomAccessFile;

final class WavRecorder {
    private static final int SAMPLE_RATE=16000;
    private AudioRecord recorder;
    private Thread worker;
    private volatile boolean recording;
    private File output;
    private final Context context;

    WavRecorder(Context context){this.context=context.getApplicationContext();}

    void start(File target) throws Exception {
        if(recording)return;
        if(context.checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)throw new SecurityException("尚未获得麦克风权限。");
        int min=AudioRecord.getMinBufferSize(SAMPLE_RATE,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT);
        if(min<=0)throw new IllegalStateException("当前设备无法初始化录音。");
        recorder=new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,SAMPLE_RATE,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT,min*2);
        if(recorder.getState()!=AudioRecord.STATE_INITIALIZED)throw new IllegalStateException("当前设备无法初始化录音。");
        output=target;recording=true;recorder.startRecording();
        worker=new Thread(()->write(min*2),"shengyu-wav-recorder");worker.start();
    }

    File stop() throws Exception {
        if(!recording)return output;recording=false;
        if(recorder!=null){try{recorder.stop();}catch(Exception ignored){}}
        if(worker!=null)worker.join(3000);
        if(recorder!=null){recorder.release();recorder=null;}
        patchHeader(output);return output;
    }

    boolean isRecording(){return recording;}

    private void write(int bufferSize){
        byte[] buffer=new byte[bufferSize];
        try(FileOutputStream out=new FileOutputStream(output)){out.write(new byte[44]);while(recording){int count=recorder.read(buffer,0,buffer.length);if(count>0)out.write(buffer,0,count);}}
        catch(Exception ignored){recording=false;}
    }

    private static void patchHeader(File file)throws Exception{
        long data=file.length()-44;long byteRate=SAMPLE_RATE*2L;
        try(RandomAccessFile out=new RandomAccessFile(file,"rw")){out.seek(0);out.writeBytes("RIFF");writeLE(out,(int)(36+data));out.writeBytes("WAVEfmt ");writeLE(out,16);writeShortLE(out,1);writeShortLE(out,1);writeLE(out,SAMPLE_RATE);writeLE(out,(int)byteRate);writeShortLE(out,2);writeShortLE(out,16);out.writeBytes("data");writeLE(out,(int)data);}
    }
    private static void writeLE(RandomAccessFile out,int value)throws Exception{out.write(value&255);out.write((value>>8)&255);out.write((value>>16)&255);out.write((value>>24)&255);}
    private static void writeShortLE(RandomAccessFile out,int value)throws Exception{out.write(value&255);out.write((value>>8)&255);}
}
