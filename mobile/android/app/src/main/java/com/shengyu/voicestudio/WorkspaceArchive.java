package com.shengyu.voicestudio;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

final class WorkspaceArchive {
    private WorkspaceArchive(){}

    static void exportZip(OutputStream target,MobileStore store,ContentResolver resolver,SharedPreferences preferences)throws Exception{
        JSONObject manifest=store.exportJson();JSONArray generations=manifest.getJSONArray("generations");JSONArray voices=manifest.getJSONArray("voices");
        try(ZipOutputStream zip=new ZipOutputStream(target)){
            for(int i=0;i<generations.length();i++){JSONObject item=generations.getJSONObject(i);String uri=item.optString("uri");if(uri.isEmpty())continue;String path="audio/"+safe(item.optString("id"))+"."+item.optString("format","wav");addUri(zip,path,Uri.parse(uri),resolver);item.put("archiveAudioPath",path);}
            for(int i=0;i<voices.length();i++){JSONObject item=voices.getJSONObject(i);String sample=item.optString("sampleUri");if(!sample.isEmpty()){String ext=sample.toLowerCase(Locale.ROOT).contains(".mp3")?".mp3":".wav";String path="voices/"+safe(item.optString("id"))+ext;addUri(zip,path,Uri.parse(sample),resolver);item.put("archiveSamplePath",path);}String preview=item.optString("previewUri");if(!preview.isEmpty()){String path="previews/"+safe(item.optString("id"))+".wav";addUri(zip,path,Uri.parse(preview),resolver);item.put("archivePreviewPath",path);}}
            JSONArray systemPreviews=new JSONArray();for(VoiceCatalog.VoiceOption voice:VoiceCatalog.system(preferences)){if(voice.previewUri.isEmpty())continue;String path="system-previews/"+safe(voice.id)+".wav";addUri(zip,path,Uri.parse(voice.previewUri),resolver);systemPreviews.put(new JSONObject().put("id",voice.id).put("path",path));}manifest.put("systemPreviews",systemPreviews);
            zip.putNextEntry(new ZipEntry("manifest.json"));zip.write(manifest.toString(2).getBytes(StandardCharsets.UTF_8));zip.closeEntry();
        }
    }

    static void importZip(InputStream source,File workDir,File filesDir,MobileStore store,ContentResolver resolver,SharedPreferences preferences)throws Exception{
        File staging=new File(workDir,"restore-"+System.currentTimeMillis());if(!staging.mkdirs())throw new IllegalStateException("无法创建恢复暂存目录。");File manifestFile=null;
        try(ZipInputStream zip=new ZipInputStream(source)){ZipEntry entry;byte[] buffer=new byte[8192];while((entry=zip.getNextEntry())!=null){if(entry.isDirectory())continue;File target=new File(staging,entry.getName()).getCanonicalFile();if(!target.getPath().startsWith(staging.getCanonicalPath()+File.separator))throw new SecurityException("备份包含非法路径。");File parent=target.getParentFile();if(parent!=null&&!parent.exists())parent.mkdirs();try(OutputStream out=new FileOutputStream(target)){int read;while((read=zip.read(buffer))>=0)out.write(buffer,0,read);}if("manifest.json".equals(entry.getName()))manifestFile=target;}}
        if(manifestFile==null)throw new IllegalArgumentException("不是有效的声屿 ZIP 备份。");JSONObject manifest=new JSONObject(new String(readFile(manifestFile),StandardCharsets.UTF_8));
        JSONArray generations=manifest.optJSONArray("generations");if(generations!=null)for(int i=0;i<generations.length();i++){JSONObject item=generations.getJSONObject(i);String path=item.optString("archiveAudioPath");if(path.isEmpty())continue;File audio=resolved(staging,path);if(audio.exists()){Uri uri=saveMedia(audio,item.optString("format","wav"),item.optString("fileName"),resolver);item.put("uri",uri.toString());item.put("size",audio.length());}}
        JSONArray voices=manifest.optJSONArray("voices");if(voices!=null)for(int i=0;i<voices.length();i++){JSONObject item=voices.getJSONObject(i);String sample=item.optString("archiveSamplePath");if(!sample.isEmpty()){File restored=copyPrivate(resolved(staging,sample),new File(filesDir,"voices"));item.put("sampleUri",Uri.fromFile(restored).toString());}String preview=item.optString("archivePreviewPath");if(!preview.isEmpty()){File restored=copyPrivate(resolved(staging,preview),new File(filesDir,"previews"));item.put("previewUri",Uri.fromFile(restored).toString());}}
        JSONArray systemPreviews=manifest.optJSONArray("systemPreviews");if(systemPreviews!=null){SharedPreferences.Editor editor=preferences.edit();for(int i=0;i<systemPreviews.length();i++){JSONObject item=systemPreviews.getJSONObject(i);File restored=copyPrivate(resolved(staging,item.getString("path")),new File(filesDir,"previews"));editor.putString("preview_"+item.getString("id"),Uri.fromFile(restored).toString());}editor.apply();}
        store.importJson(manifest);deleteTree(staging);
    }

    private static void addUri(ZipOutputStream zip,String path,Uri uri,ContentResolver resolver)throws Exception{try(InputStream in=open(uri,resolver)){if(in==null)throw new IllegalStateException("无法读取备份媒体："+path);zip.putNextEntry(new ZipEntry(path));copy(in,zip);zip.closeEntry();}}
    private static InputStream open(Uri uri,ContentResolver resolver)throws Exception{return "file".equals(uri.getScheme())?new FileInputStream(new File(uri.getPath())):resolver.openInputStream(uri);}
    private static Uri saveMedia(File file,String format,String requestedName,ContentResolver resolver)throws Exception{String ext="mp3".equals(format)?".mp3":".wav";String name=requestedName==null||requestedName.isEmpty()?"ShengYu-restored-"+System.currentTimeMillis()+ext:requestedName;ContentValues values=new ContentValues();values.put(MediaStore.Audio.Media.DISPLAY_NAME,name);values.put(MediaStore.Audio.Media.MIME_TYPE,"mp3".equals(format)?"audio/mpeg":"audio/wav");values.put(MediaStore.Audio.Media.RELATIVE_PATH,Environment.DIRECTORY_MUSIC+"/ShengYu");values.put(MediaStore.Audio.Media.IS_PENDING,1);Uri uri=resolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,values);if(uri==null)throw new IllegalStateException("无法恢复音频文件。");try(InputStream in=new FileInputStream(file);OutputStream out=resolver.openOutputStream(uri)){if(out==null)throw new IllegalStateException("无法写入恢复音频。");copy(in,out);}values.clear();values.put(MediaStore.Audio.Media.IS_PENDING,0);resolver.update(uri,values,null,null);return uri;}
    private static File copyPrivate(File source,File directory)throws Exception{if(!directory.exists()&&!directory.mkdirs())throw new IllegalStateException("无法恢复本机媒体目录。");File target=new File(directory,System.currentTimeMillis()+"-"+source.getName());try(InputStream in=new FileInputStream(source);OutputStream out=new FileOutputStream(target)){copy(in,out);}return target;}
    private static File resolved(File root,String path)throws Exception{File file=new File(root,path).getCanonicalFile();if(!file.getPath().startsWith(root.getCanonicalPath()+File.separator))throw new SecurityException("备份包含非法路径。");return file;}
    private static void copy(InputStream in,OutputStream out)throws Exception{byte[] buffer=new byte[8192];int read;while((read=in.read(buffer))>=0)out.write(buffer,0,read);}
    private static byte[] readFile(File file)throws Exception{try(InputStream in=new FileInputStream(file);ByteArrayOutputStream out=new ByteArrayOutputStream()){copy(in,out);return out.toByteArray();}}
    private static String safe(String value){return value.replaceAll("[^A-Za-z0-9._-]","_");}
    private static void deleteTree(File file){if(file==null||!file.exists())return;if(file.isDirectory()){File[] children=file.listFiles();if(children!=null)for(File child:children)deleteTree(child);}file.delete();}
}
