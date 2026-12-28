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
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

final class WorkspaceArchive {
    private static final long MAX_RESTORE_BYTES = 256L * 1024 * 1024;
    private static final long MAX_MEDIA_BYTES = 100L * 1024 * 1024;
    private static final long MAX_MANIFEST_BYTES = 8L * 1024 * 1024;
    private static final int MAX_ARCHIVE_ENTRIES = 5000;

    private WorkspaceArchive() {}

    static String readableAudioFilename(String voiceName, String text, long createdAt, String format, String fallbackId) {
        String ext = "mp3".equalsIgnoreCase(format) ? "mp3" : "wav";
        String voice = sanitizeSegment(voiceName, 16);
        String snippet = sanitizeSegment(text, 20);
        String stamp = new SimpleDateFormat("yyyyMMdd", Locale.US).format(new Date(createdAt > 0 ? createdAt : System.currentTimeMillis()));
        StringBuilder stem = new StringBuilder();
        if (!voice.isEmpty()) stem.append(voice);
        if (!snippet.isEmpty()) { if (stem.length() > 0) stem.append('-'); stem.append(snippet); }
        if (stem.length() > 0) stem.append('-').append(stamp);
        else stem.append("shengyu-").append(fallbackId != null && fallbackId.length() >= 8 ? fallbackId.substring(0, 8) : stamp);
        return stem + "." + ext;
    }

    private static String sanitizeSegment(String value, int maxLen) {
        if (value == null) return "";
        String cleaned = value
            .replaceAll("\\[[^\\]]*\\]", "")
            .replaceFirst("^\\(唱歌\\)", "")
            .replaceAll("[<>:\"/\\\\|?*\\x00-\\x1f]+", " ")
            .replaceAll("\\s+", " ")
            .trim();
        if (cleaned.length() > maxLen) cleaned = cleaned.substring(0, maxLen).trim();
        return cleaned;
    }

    static int exportSelectedAudioZip(OutputStream target, List<MobileStore.Generation> items, ContentResolver resolver) throws Exception {
        int exported = 0;
        Set<String> used = new HashSet<>();
        try (ZipOutputStream zip = new ZipOutputStream(target)) {
            for (MobileStore.Generation item : items) {
                if (item.uri == null || item.uri.isEmpty() || !"completed".equals(item.status)) continue;
                try {
                    String base = readableAudioFilename(item.voiceName, item.text, item.createdAt, item.format, item.id);
                    exported++;
                    String candidate = String.format(Locale.US, "%02d-%s", exported, base);
                    int suffix = 2;
                    while (used.contains(candidate)) {
                        String ext = base.endsWith(".mp3") ? ".mp3" : ".wav";
                        candidate = String.format(Locale.US, "%02d-%s-%d%s", exported, base.substring(0, base.length() - ext.length()), suffix++, ext);
                    }
                    used.add(candidate);
                    addUri(zip, candidate, Uri.parse(item.uri), resolver);
                } catch (Exception ignored) {
                    exported--;
                }
            }
        }
        return exported;
    }

    static void exportZip(OutputStream target, MobileStore store, ContentResolver resolver, SharedPreferences preferences) throws Exception {
        JSONObject manifest = store.exportJson();
        JSONArray generations = manifest.getJSONArray("generations");
        JSONArray voices = manifest.getJSONArray("voices");
        try (ZipOutputStream zip = new ZipOutputStream(target)) {
            for (int i = 0; i < generations.length(); i++) {
                JSONObject item = generations.getJSONObject(i);
                String uri = item.optString("uri");
                if (uri.isEmpty()) continue;
                String path = "audio/" + safe(item.optString("id")) + "." + item.optString("format", "wav");
                addUri(zip, path, Uri.parse(uri), resolver);
                item.put("archiveAudioPath", path);
            }
            for (int i = 0; i < voices.length(); i++) {
                JSONObject item = voices.getJSONObject(i);
                String sample = item.optString("sampleUri");
                if (!sample.isEmpty()) {
                    String ext = sample.toLowerCase(Locale.ROOT).contains(".mp3") ? ".mp3" : ".wav";
                    String path = "voices/" + safe(item.optString("id")) + ext;
                    addUri(zip, path, Uri.parse(sample), resolver);
                    item.put("archiveSamplePath", path);
                }
                String preview = item.optString("previewUri");
                if (!preview.isEmpty()) {
                    String path = "previews/" + safe(item.optString("id")) + ".wav";
                    addUri(zip, path, Uri.parse(preview), resolver);
                    item.put("archivePreviewPath", path);
                }
            }
            JSONArray systemPreviews = new JSONArray();
            for (VoiceCatalog.VoiceOption voice : VoiceCatalog.system(preferences)) {
                if (voice.previewUri.isEmpty()) continue;
                String path = "system-previews/" + safe(voice.id) + ".wav";
                addUri(zip, path, Uri.parse(voice.previewUri), resolver);
                systemPreviews.put(new JSONObject().put("id", voice.id).put("path", path));
            }
            manifest.put("systemPreviews", systemPreviews);
            zip.putNextEntry(new ZipEntry("manifest.json"));
            zip.write(manifest.toString(2).getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
        }
    }

    /** 双向兼容恢复：同时支持 Android 备份（schemaVersion=2）与 Web/桌面端备份（version=1, tables）。 */
    static void importZip(InputStream source, File workDir, File filesDir, MobileStore store, ContentResolver resolver, SharedPreferences preferences) throws Exception {
        File staging = new File(workDir, "restore-" + java.util.UUID.randomUUID());
        if (!staging.mkdirs()) throw new IllegalStateException("无法创建恢复暂存目录。");
        RestoreFiles restoredFiles = new RestoreFiles(resolver);
        boolean committed = false;
        try {
            File manifestFile = null;
            try (ZipInputStream zip = new ZipInputStream(source)) {
                ZipEntry entry;
                Set<String> seen = new HashSet<>();
                long totalBytes = 0;
                byte[] buffer = new byte[8192];
                while ((entry = zip.getNextEntry()) != null) {
                    String name = entry.getName();
                    String path = entry.isDirectory() ? name.substring(0, name.length() - 1) : name;
                    if (!safeArchivePath(path) || !seen.add(name) || seen.size() > MAX_ARCHIVE_ENTRIES) {
                        throw new IOException("备份条目无效或过多。");
                    }
                    if (!entry.isDirectory() && !isBackupEntry(name)) throw new IOException("备份包含不支持的文件。");
                    boolean isManifest = "manifest.json".equals(name);
                    long limit = entry.isDirectory() ? 0 : isManifest ? MAX_MANIFEST_BYTES : MAX_MEDIA_BYTES;
                    if (entry.getSize() > limit) throw new IOException("备份文件解压大小超过限制。");
                    File target = resolved(staging, path);
                    long entryBytes = 0;
                    if (entry.isDirectory()) {
                        if (zip.read() != -1) throw new IOException("备份目录条目格式无效。");
                        continue;
                    }
                    File parent = target.getParentFile();
                    if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IOException("无法创建备份暂存目录。");
                    try (OutputStream out = new FileOutputStream(target)) {
                        int read;
                        while ((read = zip.read(buffer)) != -1) {
                            entryBytes += read;
                            totalBytes += read;
                            if (entryBytes > limit || totalBytes > MAX_RESTORE_BYTES) throw new IOException("备份解压大小超过限制。");
                            out.write(buffer, 0, read);
                        }
                    }
                    if (isManifest) manifestFile = target;
                }
            }
            if (manifestFile == null) throw new IllegalArgumentException("不是有效的声屿 ZIP 备份。");
            JSONObject raw = new JSONObject(new String(readFile(manifestFile), StandardCharsets.UTF_8));

            if (raw.optInt("version", 0) == 1 && raw.optJSONObject("tables") != null) {
                importWebDesktopManifest(raw.getJSONObject("tables"), staging, filesDir, store, restoredFiles);
                committed = true;
                return;
            }

            if (raw.optInt("schemaVersion", 0) != 2) throw new IOException("不支持的声屿备份版本。");
            JSONArray generations = raw.optJSONArray("generations");
            if (generations != null) {
                for (int i = 0; i < generations.length(); i++) {
                    JSONObject item = generations.getJSONObject(i);
                    item.put("uri", "");
                    String path = item.optString("archiveAudioPath");
                    if (path.isEmpty()) continue;
                    File audio = resolved(staging, path);
                    if (audio.exists()) {
                        Uri uri = restoredFiles.saveAudio(audio, item.optString("format", "wav"), item.optString("fileName"));
                        item.put("uri", uri.toString());
                        item.put("size", audio.length());
                    }
                }
            }
            JSONArray voices = raw.optJSONArray("voices");
            if (voices != null) {
                for (int i = 0; i < voices.length(); i++) {
                    JSONObject item = voices.getJSONObject(i);
                    item.put("sampleUri", "");
                    item.put("previewUri", "");
                    String sample = item.optString("archiveSamplePath");
                    if (!sample.isEmpty() && resolved(staging, sample).isFile()) {
                        File restored = restoredFiles.savePrivate(resolved(staging, sample), new File(filesDir, "voices"));
                        item.put("sampleUri", Uri.fromFile(restored).toString());
                    }
                    String preview = item.optString("archivePreviewPath");
                    if (!preview.isEmpty() && resolved(staging, preview).isFile()) {
                        File restored = restoredFiles.savePrivate(resolved(staging, preview), new File(filesDir, "previews"));
                        item.put("previewUri", Uri.fromFile(restored).toString());
                    }
                }
            }
            JSONArray systemPreviews = raw.optJSONArray("systemPreviews");
            SharedPreferences.Editor editor = preferences.edit();
            if (systemPreviews != null) {
                Set<String> allowedIds = new HashSet<>();
                for (VoiceCatalog.VoiceOption voice : VoiceCatalog.system(preferences)) allowedIds.add(voice.id);
                for (int i = 0; i < systemPreviews.length(); i++) {
                    JSONObject item = systemPreviews.getJSONObject(i);
                    String id = item.getString("id");
                    if (!allowedIds.contains(id)) continue;
                    File sourceFile = resolved(staging, item.getString("path"));
                    if (!sourceFile.isFile()) continue;
                    File restored = restoredFiles.savePrivate(sourceFile, new File(filesDir, "previews"));
                    editor.putString("preview_" + id, Uri.fromFile(restored).toString());
                }
            }
            store.importJson(raw);
            committed = true;
            editor.apply();
        } finally {
            if (!committed) restoredFiles.rollback();
            deleteTree(staging);
        }
    }

    private static void importWebDesktopManifest(JSONObject tables, File staging, File filesDir, MobileStore store, RestoreFiles restoredFiles) throws Exception {
        JSONObject converted = new JSONObject();
        JSONArray outProjects = new JSONArray();
        JSONArray srcProjects = tables.optJSONArray("projects");
        if (srcProjects != null) {
            for (int i = 0; i < srcProjects.length(); i++) {
                JSONObject p = srcProjects.getJSONObject(i);
                outProjects.put(new JSONObject()
                    .put("id", p.optString("id"))
                    .put("title", p.optString("title", "桌面项目") + " · 恢复")
                    .put("script", p.optString("script"))
                    .put("defaultMode", p.optString("defaultMode", "preset"))
                    .put("voiceId", p.optString("voiceAssetId"))
                    .put("direction", p.optString("direction"))
                    .put("segmentsJson", p.optString("segmentsJson"))
                    .put("updatedAt", p.optLong("updatedAt", System.currentTimeMillis())));
            }
        }
        converted.put("projects", outProjects);

        JSONArray outVoices = new JSONArray();
        JSONArray srcVoices = tables.optJSONArray("voices");
        if (srcVoices != null) {
            for (int i = 0; i < srcVoices.length(); i++) {
                JSONObject v = srcVoices.getJSONObject(i);
                if (v.optBoolean("protected", false)) continue;
                String samplePath = v.optString("samplePath");
                String previewPath = v.optString("previewAudioPath");
                String sampleUri = "";
                String previewUri = "";
                if (!samplePath.isEmpty()) {
                    File file = resolved(staging, "files/" + samplePath);
                    if (file.exists()) sampleUri = Uri.fromFile(restoredFiles.savePrivate(file, new File(filesDir, "voices"))).toString();
                }
                if (!previewPath.isEmpty()) {
                    File file = resolved(staging, "files/" + previewPath);
                    if (file.exists()) previewUri = Uri.fromFile(restoredFiles.savePrivate(file, new File(filesDir, "previews"))).toString();
                }
                StringBuilder tags = new StringBuilder();
                try {
                    JSONArray arr = new JSONArray(v.optString("tagsJson", "[]"));
                    for (int t = 0; t < arr.length(); t++) { if (t > 0) tags.append(','); tags.append(arr.optString(t)); }
                } catch (Exception ignored) {}
                outVoices.put(new JSONObject()
                    .put("id", v.optString("id"))
                    .put("kind", v.optString("kind", "design"))
                    .put("origin", "user")
                    .put("name", v.optString("name", "桌面音色") + " · 恢复")
                    .put("description", v.optString("description"))
                    .put("value", v.optString("description"))
                    .put("sampleUri", sampleUri)
                    .put("previewUri", previewUri)
                    .put("language", v.optString("language", "zh"))
                    .put("gender", v.optString("gender", "neutral"))
                    .put("tags", tags.toString())
                    .put("previewText", v.optString("previewText"))
                    .put("authorized", v.optBoolean("authorized", false))
                    .put("protected", false)
                    .put("favorite", v.optBoolean("favorite", false))
                    .put("createdAt", v.optLong("createdAt", System.currentTimeMillis())));
            }
        }
        converted.put("voices", outVoices);

        JSONArray outGenerations = new JSONArray();
        JSONArray srcGenerations = tables.optJSONArray("generations");
        if (srcGenerations != null) {
            for (int i = 0; i < srcGenerations.length(); i++) {
                JSONObject g = srcGenerations.getJSONObject(i);
                String audioPath = g.optString("audioPath");
                String format = g.optString("format", "wav");
                String text = "";
                String direction = "";
                try {
                    JSONObject input = new JSONObject(g.optString("inputJson", "{}"));
                    text = input.optString("text");
                    direction = input.optString("direction", input.optString("description"));
                } catch (Exception ignored) {}
                String voiceName = "桌面音色";
                String source = "user";
                try {
                    JSONObject snap = new JSONObject(g.optString("voiceSnapshotJson", "{}"));
                    if (!snap.optString("name").isEmpty()) voiceName = snap.optString("name");
                    if (!snap.optString("origin").isEmpty()) source = snap.optString("origin");
                } catch (Exception ignored) {}
                long createdAt = g.optLong("createdAt", System.currentTimeMillis());
                String fileName = readableAudioFilename(voiceName, text, createdAt, format, g.optString("id"));
                String uriStr = "";
                long size = 0;
                if (!audioPath.isEmpty()) {
                    File audio = resolved(staging, "files/" + audioPath);
                    if (audio.exists()) {
                        Uri saved = restoredFiles.saveAudio(audio, format, fileName);
                        uriStr = saved.toString();
                        size = audio.length();
                    }
                }
                outGenerations.put(new JSONObject()
                    .put("id", g.optString("id"))
                    .put("projectId", g.optString("projectId"))
                    .put("uri", uriStr)
                    .put("fileName", fileName)
                    .put("text", text)
                    .put("direction", direction)
                    .put("voiceId", g.optString("voiceAssetId"))
                    .put("voiceName", voiceName)
                    .put("mode", g.optString("mode", "preset"))
                    .put("source", source)
                    .put("model", g.optString("model", "mimo-v2.5-tts"))
                    .put("format", format)
                    .put("status", g.optString("status", "completed"))
                    .put("usage", g.optString("usageJson"))
                    .put("error", g.optString("error"))
                    .put("size", size)
                    .put("elapsedMs", g.optLong("elapsedMs", 0))
                    .put("durationMs", g.optLong("durationMs", 0))
                    .put("createdAt", createdAt)
                    .put("deletedAt", g.optLong("deletedAt", 0))
                    .put("purgeAt", g.optLong("purgeAt", 0)));
            }
        }
        converted.put("generations", outGenerations);
        store.importJson(converted);
    }

    private static void addUri(ZipOutputStream zip, String path, Uri uri, ContentResolver resolver) throws Exception {
        try (InputStream in = open(uri, resolver)) {
            if (in == null) throw new IllegalStateException("无法读取备份媒体：" + path);
            zip.putNextEntry(new ZipEntry(path));
            copy(in, zip);
            zip.closeEntry();
        }
    }

    private static InputStream open(Uri uri, ContentResolver resolver) throws Exception {
        return "file".equals(uri.getScheme()) ? new FileInputStream(new File(uri.getPath())) : resolver.openInputStream(uri);
    }

    private static Uri saveMedia(File file, String format, String requestedName, ContentResolver resolver) throws Exception {
        String ext = "mp3".equals(format) ? ".mp3" : ".wav";
        String name = sanitizeSegment(requestedName, 120);
        if (name.isEmpty()) name = "ShengYu-restored-" + System.currentTimeMillis();
        if (!name.toLowerCase(Locale.ROOT).endsWith(ext)) name += ext;
        ContentValues values = new ContentValues();
        values.put(MediaStore.Audio.Media.DISPLAY_NAME, name);
        values.put(MediaStore.Audio.Media.MIME_TYPE, "mp3".equals(format) ? "audio/mpeg" : "audio/wav");
        values.put(MediaStore.Audio.Media.RELATIVE_PATH, Environment.DIRECTORY_MUSIC + "/ShengYu");
        values.put(MediaStore.Audio.Media.IS_PENDING, 1);
        Uri uri = resolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IllegalStateException("无法恢复音频文件。");
        try {
            try (InputStream in = new FileInputStream(file); OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new IOException("无法写入恢复音频。");
                copy(in, out);
            }
            values.clear();
            values.put(MediaStore.Audio.Media.IS_PENDING, 0);
            resolver.update(uri, values, null, null);
            return uri;
        } catch (Exception error) {
            try { resolver.delete(uri, null, null); } catch (Exception ignored) {}
            throw error;
        }
    }

    private static final class RestoreFiles {
        final ContentResolver resolver;
        final java.util.List<Uri> audio = new java.util.ArrayList<>();
        final java.util.List<File> privateMedia = new java.util.ArrayList<>();

        RestoreFiles(ContentResolver resolver) { this.resolver = resolver; }

        Uri saveAudio(File file, String format, String name) throws Exception {
            Uri uri = saveMedia(file, format, name, resolver);
            audio.add(uri);
            return uri;
        }

        File savePrivate(File source, File directory) throws Exception {
            if (!directory.exists() && !directory.mkdirs()) throw new IOException("无法创建本机媒体目录。");
            String suffix = source.getName().toLowerCase(Locale.ROOT).endsWith(".mp3") ? ".mp3" : ".wav";
            File target = File.createTempFile("restored-", suffix, directory);
            privateMedia.add(target);
            try (InputStream in = new FileInputStream(source); OutputStream out = new FileOutputStream(target)) {
                copy(in, out);
            }
            return target;
        }

        void rollback() {
            for (Uri uri : audio) {
                try { resolver.delete(uri, null, null); } catch (Exception ignored) {}
            }
            for (File file : privateMedia) file.delete();
        }
    }

    private static boolean safeArchivePath(String path) {
        if (path.isEmpty() || path.length() > 512 || path.matches(".*[\\\\:\\x00-\\x1f\\x7f].*")) return false;
        for (String part : path.split("/", -1)) if (part.isEmpty() || part.equals(".") || part.equals("..")) return false;
        return true;
    }

    private static boolean isBackupEntry(String name) {
        return name.equals("manifest.json") ||
            name.matches("(?i)(?:files/)?(?:audio|voices|previews|system-previews)/[^/]+\\.(?:wav|mp3|pcm16)");
    }

    private static File resolved(File root, String path) throws Exception {
        if (!safeArchivePath(path)) throw new SecurityException("备份包含非法路径。");
        File file = new File(root, path).getCanonicalFile();
        if (!file.getPath().startsWith(root.getCanonicalPath() + File.separator)) throw new SecurityException("备份包含非法路径。");
        return file;
    }

    private static void copy(InputStream in, OutputStream out) throws Exception {
        byte[] buffer = new byte[8192];
        int read;
        while ((read = in.read(buffer)) >= 0) out.write(buffer, 0, read);
    }

    private static byte[] readFile(File file) throws Exception {
        try (InputStream in = new FileInputStream(file); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            copy(in, out);
            return out.toByteArray();
        }
    }

    private static String safe(String value) { return value.replaceAll("[^A-Za-z0-9._-]", "_"); }

    private static void deleteTree(File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) for (File child : children) deleteTree(child);
        }
        file.delete();
    }
}
