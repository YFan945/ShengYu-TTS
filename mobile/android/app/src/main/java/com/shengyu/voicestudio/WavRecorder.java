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

    synchronized void start(File target) throws Exception {
        if(recording)return;
        if(context.checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)throw new SecurityException("尚未获得麦克风权限。");
        int min=AudioRecord.getMinBufferSize(SAMPLE_RATE,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT);
        if(min<=0)throw new IllegalStateException("当前设备无法初始化录音。");
        AudioRecord created=new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,SAMPLE_RATE,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT,min*2);
        if(created.getState()!=AudioRecord.STATE_INITIALIZED){
            try{created.release();}catch(Exception ignored){}
            throw new IllegalStateException("当前设备无法初始化录音。");
        }
        try{
            created.startRecording();
        }catch(Exception error){
            try{created.release();}catch(Exception ignored){}
            throw error;
        }
        recorder=created;
        output=target;recording=true;
        worker=new Thread(()->write(created,target,min*2),"shengyu-wav-recorder");worker.start();
    }

    synchronized File stop() throws Exception {
        boolean hadActive=recording||recorder!=null||worker!=null;
        recording=false;
        if(!hadActive)return output;
        if(recorder!=null){try{recorder.stop();}catch(Exception ignored){}}
        if(worker!=null){
            worker.join(3000);
            if(worker.isAlive())worker.interrupt();
            worker=null;
        }
        if(recorder!=null){try{recorder.release();}catch(Exception ignored){}recorder=null;}
        if(output!=null&&output.exists()&&output.length()>=44)patchHeader(output);
        return output;
    }

    boolean isRecording(){return recording;}

    private void write(AudioRecord activeRecorder,File target,int bufferSize){
        byte[] buffer=new byte[bufferSize];
        try(FileOutputStream out=new FileOutputStream(target)){out.write(new byte[44]);while(recording){int count=activeRecorder.read(buffer,0,buffer.length);if(count<0){recording=false;break;}if(count>0)out.write(buffer,0,count);}}
        catch(Exception ignored){recording=false;}
    }

    private static void patchHeader(File file)throws Exception{
        long data=Math.max(0L,file.length()-44L);long byteRate=SAMPLE_RATE*2L;
        try(RandomAccessFile out=new RandomAccessFile(file,"rw")){out.seek(0);out.writeBytes("RIFF");writeLE(out,(int)(36+data));out.writeBytes("WAVEfmt ");writeLE(out,16);writeShortLE(out,1);writeShortLE(out,1);writeLE(out,SAMPLE_RATE);writeLE(out,(int)byteRate);writeShortLE(out,2);writeShortLE(out,16);out.writeBytes("data");writeLE(out,(int)data);}
    }
    private static void writeLE(RandomAccessFile out,int value)throws Exception{out.write(value&255);out.write((value>>8)&255);out.write((value>>16)&255);out.write((value>>24)&255);}
    private static void writeShortLE(RandomAccessFile out,int value)throws Exception{out.write(value&255);out.write((value>>8)&255);}
}
