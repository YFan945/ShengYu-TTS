package com.shengyu.voicestudio;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.HashMap;
import java.util.UUID;

final class MobileStore extends SQLiteOpenHelper {
    static final long TRASH_RETENTION_MS = 7L * 24 * 60 * 60 * 1000;

    static final class Generation {
        String id="", projectId="", uri="", fileName="", text="", direction="", voiceId="", voiceName="", mode="preset", source="official";
        String model="", format="wav", status="completed", usage="", error="";
        long size, elapsedMs, durationMs, createdAt, deletedAt, purgeAt;
    }

    static final class GenerationFilter {
        boolean trash;
        String projectId="", query="", mode="", source="", status="";
        long from, to;
    }

    static final class Voice {
        String id="", kind="design", origin="user", name="", description="", value="", sampleUri="", previewUri="";
        String language="zh", gender="neutral", tags="", previewText="";
        boolean favorite, authorized, protectedVoice;
        long createdAt;
    }

    static final class Project {
        String id="", title="第一段声音", script="", defaultMode="preset", voiceId="", direction="", segmentsJson="";
        long updatedAt;
    }

    private static MobileStore sharedInstance;

    static synchronized MobileStore getInstance(Context context) {
        if (sharedInstance == null) sharedInstance = new MobileStore(context.getApplicationContext());
        return sharedInstance;
    }

    MobileStore(Context context) { super(context, "shengyu-mobile.db", null, 4); }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE generations (id TEXT PRIMARY KEY, project_id TEXT, uri TEXT NOT NULL DEFAULT '', file_name TEXT NOT NULL DEFAULT '', text TEXT, direction TEXT, voice_id TEXT, voice_name TEXT, mode TEXT, source TEXT, model TEXT, format TEXT, status TEXT DEFAULT 'completed', usage TEXT, error TEXT, size INTEGER, elapsed_ms INTEGER, duration_ms INTEGER, created_at INTEGER, deleted_at INTEGER DEFAULT 0, purge_at INTEGER DEFAULT 0)");
        db.execSQL("CREATE TABLE voices (id TEXT PRIMARY KEY, kind TEXT NOT NULL, origin TEXT DEFAULT 'user', name TEXT NOT NULL, description TEXT, value TEXT, sample_uri TEXT, preview_uri TEXT, language TEXT DEFAULT 'zh', gender TEXT DEFAULT 'neutral', tags TEXT, preview_text TEXT, authorized INTEGER DEFAULT 0, protected INTEGER DEFAULT 0, favorite INTEGER DEFAULT 0, created_at INTEGER)");
        db.execSQL("CREATE TABLE projects (id TEXT PRIMARY KEY, title TEXT NOT NULL, script TEXT, default_mode TEXT, voice_id TEXT, direction TEXT, segments_json TEXT, updated_at INTEGER)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_generations_deleted_created ON generations(deleted_at, created_at DESC)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_generations_voice ON generations(voice_id)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_generations_project ON generations(project_id)");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if (oldVersion < 2) {
            String[] generationColumns = {
                "project_id TEXT", "voice_id TEXT", "source TEXT DEFAULT 'official'", "status TEXT DEFAULT 'completed'", "usage TEXT", "error TEXT", "duration_ms INTEGER DEFAULT 0", "purge_at INTEGER DEFAULT 0"
            };
            String[] voiceColumns = {
                "origin TEXT DEFAULT 'user'", "preview_uri TEXT", "language TEXT DEFAULT 'zh'", "gender TEXT DEFAULT 'neutral'", "tags TEXT", "preview_text TEXT", "authorized INTEGER DEFAULT 0", "protected INTEGER DEFAULT 0"
            };
            for (String column : generationColumns) db.execSQL("ALTER TABLE generations ADD COLUMN " + column);
            for (String column : voiceColumns) db.execSQL("ALTER TABLE voices ADD COLUMN " + column);
            db.execSQL("CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, title TEXT NOT NULL, script TEXT, default_mode TEXT, updated_at INTEGER)");
        }
        if (oldVersion < 3) {
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_generations_deleted_created ON generations(deleted_at, created_at DESC)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_generations_voice ON generations(voice_id)");
        }
        if (oldVersion < 4) {
            for (String column : new String[]{"voice_id TEXT", "direction TEXT", "segments_json TEXT"}) {
                try { db.execSQL("ALTER TABLE projects ADD COLUMN " + column); } catch (Exception ignored) {}
            }
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_generations_project ON generations(project_id)");
        }
    }

    Project getOrCreateProject() {
        try (Cursor c=getReadableDatabase().query("projects",null,null,null,null,null,"updated_at DESC","1")) {
            if (c.moveToFirst()) return readProject(c);
        }
        Project p=new Project(); p.id=UUID.randomUUID().toString(); p.updatedAt=System.currentTimeMillis(); saveProject(p); return p;
    }

    void saveProject(Project p) {
        ContentValues v=new ContentValues(); v.put("id",p.id); v.put("title",p.title); v.put("script",p.script); v.put("default_mode",p.defaultMode); v.put("voice_id",p.voiceId); v.put("direction",p.direction); v.put("segments_json",p.segmentsJson); v.put("updated_at",p.updatedAt);
        getWritableDatabase().insertWithOnConflict("projects",null,v,SQLiteDatabase.CONFLICT_REPLACE);
    }

    void deleteProject(String id) {
        if (scalar("SELECT COUNT(*) FROM projects") <= 1) return;
        getWritableDatabase().delete("projects","id=?",new String[]{id});
    }

    List<Project> listProjects() {
        List<Project> out=new ArrayList<>(); try(Cursor c=getReadableDatabase().query("projects",null,null,null,null,null,"updated_at DESC")){while(c.moveToNext())out.add(readProject(c));} return out;
    }

    void addGeneration(Generation g) { getWritableDatabase().insertWithOnConflict("generations",null,generationValues(g),SQLiteDatabase.CONFLICT_REPLACE); }
    boolean hasUri(String uri) { try(Cursor c=getReadableDatabase().rawQuery("SELECT 1 FROM generations WHERE uri=? LIMIT 1",new String[]{uri})){return c.moveToFirst();} }

    List<Generation> listGenerations(boolean trash,String query) { GenerationFilter f=new GenerationFilter(); f.trash=trash; f.query=query==null?"":query; return listGenerations(f); }
    List<Generation> listGenerations(GenerationFilter f) {
        List<String> clauses=new ArrayList<>(); List<String> args=new ArrayList<>(); clauses.add(f.trash?"deleted_at>0":"deleted_at=0");
        if(f.projectId!=null&&!f.projectId.isEmpty()){clauses.add("project_id=?");args.add(f.projectId);}
        if(!f.query.trim().isEmpty()){clauses.add("(text LIKE ? ESCAPE '\\' OR direction LIKE ? ESCAPE '\\' OR voice_name LIKE ? ESCAPE '\\' OR file_name LIKE ? ESCAPE '\\')");String escaped=f.query.trim().replace("\\","\\\\").replace("%","\\%").replace("_","\\_");String q="%"+escaped+"%";for(int i=0;i<4;i++)args.add(q);}
        if(!f.mode.isEmpty()){clauses.add("mode=?");args.add(f.mode);} if(!f.source.isEmpty()){clauses.add("source=?");args.add(f.source);} if(!f.status.isEmpty()){clauses.add("status=?");args.add(f.status);}
        if(f.from>0){clauses.add("created_at>=?");args.add(String.valueOf(f.from));} if(f.to>0){clauses.add("created_at<=?");args.add(String.valueOf(f.to));}
        List<Generation> out=new ArrayList<>(); try(Cursor c=getReadableDatabase().query("generations",null,String.join(" AND ",clauses),args.toArray(new String[0]),null,null,"created_at DESC")){while(c.moveToNext())out.add(readGeneration(c));} return out;
    }

    void trash(String id){ContentValues v=new ContentValues();long now=System.currentTimeMillis();v.put("deleted_at",now);v.put("purge_at",now+TRASH_RETENTION_MS);getWritableDatabase().update("generations",v,"id=?",new String[]{id});}
    void restore(String id){ContentValues v=new ContentValues();v.put("deleted_at",0);v.put("purge_at",0);getWritableDatabase().update("generations",v,"id=?",new String[]{id});}
    void removeGeneration(String id){getWritableDatabase().delete("generations","id=?",new String[]{id});}
    List<Generation> expiredTrash(){GenerationFilter f=new GenerationFilter();f.trash=true;List<Generation> out=new ArrayList<>();long now=System.currentTimeMillis();for(Generation g:listGenerations(f))if(g.purgeAt>0&&g.purgeAt<=now)out.add(g);return out;}
    List<Generation> failedGenerations(){GenerationFilter f=new GenerationFilter();f.status="failed";return listGenerations(f);}

    void saveVoice(Voice voice){getWritableDatabase().insertWithOnConflict("voices",null,voiceValues(voice),SQLiteDatabase.CONFLICT_REPLACE);}
    List<Voice> listVoices(){List<Voice> out=new ArrayList<>();try(Cursor c=getReadableDatabase().query("voices",null,null,null,null,null,"created_at DESC")){while(c.moveToNext())out.add(readVoice(c));}return out;}
    Voice findVoice(String id){try(Cursor c=getReadableDatabase().query("voices",null,"id=?",new String[]{id},null,null,null,"1")){return c.moveToFirst()?readVoice(c):null;}}
    void setFavorite(String id,boolean favorite){ContentValues v=new ContentValues();v.put("favorite",favorite?1:0);getWritableDatabase().update("voices",v,"id=?",new String[]{id});}
    void setPreviewUri(String id,String uri){ContentValues v=new ContentValues();v.put("preview_uri",uri);getWritableDatabase().update("voices",v,"id=?",new String[]{id});}
    void updateVoiceMetadata(String id,String name,String description){
        updateVoiceMetadata(id,name,description,null);
    }
    void updateVoiceMetadata(String id,String name,String description,String tags){
        Voice existing=findVoice(id);
        ContentValues v=new ContentValues();v.put("name",name);v.put("description",description);
        if(tags!=null)v.put("tags",tags);
        if(existing!=null&&"design".equals(existing.kind)){
            v.put("value",description);
            if(!description.equals(existing.description))v.put("preview_uri","");
        }
        getWritableDatabase().update("voices",v,"id=?",new String[]{id});
    }
    void removeVoice(String id){getWritableDatabase().delete("voices","id=?",new String[]{id});}

    long[] stats(){
        long generations=scalar("SELECT COUNT(*) FROM generations"); long bytes=scalar("SELECT COALESCE(SUM(size),0) FROM generations"); long trash=scalar("SELECT COUNT(*) FROM generations WHERE deleted_at>0");
        long projects=scalar("SELECT COUNT(*) FROM projects"); long voices=scalar("SELECT COUNT(*) FROM voices"); return new long[]{generations,bytes,trash,projects,voices};
    }
    long databaseBytes(){java.io.File file=new java.io.File(getReadableDatabase().getPath());return file.exists()?file.length():0;}

    JSONObject exportJson() throws Exception {
        JSONArray generations=new JSONArray();for(Generation g:listAllGenerations())generations.put(generationJson(g));
        JSONArray voices=new JSONArray();for(Voice v:listVoices())voices.put(voiceJson(v));
        JSONArray projects=new JSONArray();for(Project p:listProjects())projects.put(new JSONObject().put("id",p.id).put("title",p.title).put("script",p.script).put("defaultMode",p.defaultMode).put("voiceId",p.voiceId).put("direction",p.direction).put("segmentsJson",p.segmentsJson).put("updatedAt",p.updatedAt));
        return new JSONObject().put("schemaVersion",2).put("exportedAt",System.currentTimeMillis()).put("projects",projects).put("generations",generations).put("voices",voices);
    }

    void importJson(JSONObject root) throws Exception {
        Map<String, String> projectIds = new HashMap<>(), voiceIds = new HashMap<>();
        Map<String, Generation> restoredAudio = new HashMap<>();
        List<Project> drafts = new ArrayList<>();
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            JSONArray projects = root.optJSONArray("projects");
            if (projects != null) for (int i = 0; i < projects.length(); i++) {
                JSONObject item = projects.getJSONObject(i);
                String oldId = optStr(item, "id", "");
                Project draft = new Project();
                draft.id = uniqueId("projects", oldId);
                if (!oldId.isEmpty()) projectIds.put(oldId, draft.id);
                draft.title = optStr(item, "title", "第一段声音");
                draft.script = optStr(item, "script", "");
                draft.defaultMode = optStr(item, "defaultMode", "preset");
                draft.voiceId = optStr(item, "voiceId", optStr(item, "voiceAssetId", ""));
                draft.direction = optStr(item, "direction", "");
                draft.segmentsJson = optStr(item, "segmentsJson", "");
                draft.updatedAt = item.optLong("updatedAt", System.currentTimeMillis());
                saveProject(draft);
                drafts.add(draft);
            }
            JSONArray voices = root.optJSONArray("voices");
            if (voices != null) for (int i = 0; i < voices.length(); i++) {
                Voice voice = voiceFromJson(voices.getJSONObject(i));
                if (voice.protectedVoice) continue;
                String oldId = voice.id;
                voice.id = uniqueId("voices", oldId);
                if (!oldId.isEmpty()) voiceIds.put(oldId, voice.id);
                saveVoice(voice);
            }
            JSONArray generations = root.optJSONArray("generations");
            if (generations != null) for (int i = 0; i < generations.length(); i++) {
                Generation generation = generationFromJson(generations.getJSONObject(i));
                String oldId = generation.id;
                generation.id = uniqueId("generations", oldId);
                generation.projectId = projectIds.getOrDefault(generation.projectId, "");
                generation.voiceId = voiceIds.getOrDefault(generation.voiceId, generation.voiceId);
                if (!oldId.isEmpty() && "completed".equals(generation.status) && !generation.uri.isEmpty()) restoredAudio.put(oldId, generation);
                addGeneration(generation);
            }
            for (Project draft : drafts) {
                draft.voiceId = voiceIds.getOrDefault(draft.voiceId, draft.voiceId);
                draft.segmentsJson = relinkSegments(draft.segmentsJson, voiceIds, restoredAudio);
                saveProject(draft);
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    private String relinkSegments(String raw, Map<String, String> voiceIds, Map<String, Generation> audio) throws Exception {
        if (raw.isEmpty() || "null".equals(raw)) return "";
        JSONArray input;
        try { input = new JSONArray(raw); } catch (org.json.JSONException ignored) { return ""; }
        for (int i = 0; i < input.length(); i++) {
            JSONObject segment = input.optJSONObject(i);
            if (segment == null) continue;
            String voice = optStr(segment, "voiceAssetId", "");
            segment.put("voiceAssetId", voiceIds.getOrDefault(voice, voice));
            Generation generation = audio.get(optStr(segment, "generationId", ""));
            segment.put("generationId", generation == null ? "" : generation.id);
            segment.put("audioUri", generation == null ? "" : generation.uri);
            segment.remove("audioUrl");
        }
        return input.toString();
    }

    private String uniqueId(String table,String requested){if(!"projects".equals(table)&&!"voices".equals(table)&&!"generations".equals(table))throw new IllegalArgumentException("Invalid table: "+table);String id=requested.isEmpty()?UUID.randomUUID().toString():requested;try(Cursor c=getReadableDatabase().rawQuery("SELECT 1 FROM "+table+" WHERE id=?",new String[]{id})){return c.moveToFirst()?UUID.randomUUID().toString():id;}}
    private long scalar(String sql){try(Cursor c=getReadableDatabase().rawQuery(sql,null)){return c.moveToFirst()?c.getLong(0):0;}}
    private List<Generation> listAllGenerations(){List<Generation>out=new ArrayList<>();try(Cursor c=getReadableDatabase().query("generations",null,null,null,null,null,"created_at DESC")){while(c.moveToNext())out.add(readGeneration(c));}return out;}

    private ContentValues generationValues(Generation g){ContentValues v=new ContentValues();v.put("id",g.id);v.put("project_id",g.projectId);v.put("uri",g.uri);v.put("file_name",g.fileName);v.put("text",g.text);v.put("direction",g.direction);v.put("voice_id",g.voiceId);v.put("voice_name",g.voiceName);v.put("mode",g.mode);v.put("source",g.source);v.put("model",g.model);v.put("format",g.format);v.put("status",g.status);v.put("usage",g.usage);v.put("error",g.error);v.put("size",g.size);v.put("elapsed_ms",g.elapsedMs);v.put("duration_ms",g.durationMs);v.put("created_at",g.createdAt);v.put("deleted_at",g.deletedAt);v.put("purge_at",g.purgeAt);return v;}
    private Generation readGeneration(Cursor c){Generation g=new Generation();g.id=s(c,"id");g.projectId=s(c,"project_id");g.uri=s(c,"uri");g.fileName=s(c,"file_name");g.text=s(c,"text");g.direction=s(c,"direction");g.voiceId=s(c,"voice_id");g.voiceName=s(c,"voice_name");g.mode=s(c,"mode");g.source=s(c,"source");g.model=s(c,"model");g.format=s(c,"format");g.status=s(c,"status");g.usage=s(c,"usage");g.error=s(c,"error");g.size=l(c,"size");g.elapsedMs=l(c,"elapsed_ms");g.durationMs=l(c,"duration_ms");g.createdAt=l(c,"created_at");g.deletedAt=l(c,"deleted_at");g.purgeAt=l(c,"purge_at");return g;}
    private ContentValues voiceValues(Voice v){ContentValues o=new ContentValues();o.put("id",v.id);o.put("kind",v.kind);o.put("origin",v.origin);o.put("name",v.name);o.put("description",v.description);o.put("value",v.value);o.put("sample_uri",v.sampleUri);o.put("preview_uri",v.previewUri);o.put("language",v.language);o.put("gender",v.gender);o.put("tags",v.tags);o.put("preview_text",v.previewText);o.put("authorized",v.authorized?1:0);o.put("protected",v.protectedVoice?1:0);o.put("favorite",v.favorite?1:0);o.put("created_at",v.createdAt);return o;}
    private Voice readVoice(Cursor c){Voice v=new Voice();v.id=s(c,"id");v.kind=s(c,"kind");v.origin=s(c,"origin");v.name=s(c,"name");v.description=s(c,"description");v.value=s(c,"value");v.sampleUri=s(c,"sample_uri");v.previewUri=s(c,"preview_uri");v.language=s(c,"language");v.gender=s(c,"gender");v.tags=s(c,"tags");v.previewText=s(c,"preview_text");v.authorized=l(c,"authorized")==1;v.protectedVoice=l(c,"protected")==1;v.favorite=l(c,"favorite")==1;v.createdAt=l(c,"created_at");return v;}
    private Project readProject(Cursor c){Project p=new Project();p.id=s(c,"id");p.title=s(c,"title");p.script=s(c,"script");p.defaultMode=s(c,"default_mode");p.voiceId=s(c,"voice_id");p.direction=s(c,"direction");p.segmentsJson=s(c,"segments_json");p.updatedAt=l(c,"updated_at");return p;}

    private JSONObject generationJson(Generation g)throws Exception{return new JSONObject().put("id",g.id).put("projectId",g.projectId).put("uri",g.uri).put("fileName",g.fileName).put("text",g.text).put("direction",g.direction).put("voiceId",g.voiceId).put("voiceName",g.voiceName).put("mode",g.mode).put("source",g.source).put("model",g.model).put("format",g.format).put("status",g.status).put("usage",g.usage).put("error",g.error).put("size",g.size).put("elapsedMs",g.elapsedMs).put("durationMs",g.durationMs).put("createdAt",g.createdAt).put("deletedAt",g.deletedAt).put("purgeAt",g.purgeAt);}
    private static String optStr(JSONObject o, String key, String fallback) {
        if (o == null || o.isNull(key)) return fallback;
        String value = o.optString(key, fallback);
        return value == null ? fallback : value;
    }

    private Generation generationFromJson(JSONObject o){Generation g=new Generation();g.id=optStr(o,"id","");g.projectId=optStr(o,"projectId","");g.uri=optStr(o,"uri","");g.fileName=optStr(o,"fileName","");g.text=optStr(o,"text","");g.direction=optStr(o,"direction","");g.voiceId=optStr(o,"voiceId","");g.voiceName=optStr(o,"voiceName","");g.mode=optStr(o,"mode","preset");g.source=optStr(o,"source","user");g.model=optStr(o,"model","");String fmt=optStr(o,"format","wav");g.format="mp3".equalsIgnoreCase(fmt)?"mp3":"wav";String st=optStr(o,"status","completed");g.status=("queued".equals(st)||"running".equals(st))?"failed":st;g.usage=optStr(o,"usage","");g.error=optStr(o,"error","");g.size=o.optLong("size");g.elapsedMs=o.optLong("elapsedMs");g.durationMs=o.optLong("durationMs");g.createdAt=o.optLong("createdAt",System.currentTimeMillis());g.deletedAt=o.optLong("deletedAt");g.purgeAt=o.optLong("purgeAt");return g;}
    private JSONObject voiceJson(Voice v)throws Exception{return new JSONObject().put("id",v.id).put("kind",v.kind).put("origin",v.origin).put("name",v.name).put("description",v.description).put("value",v.value).put("sampleUri",v.sampleUri).put("previewUri",v.previewUri).put("language",v.language).put("gender",v.gender).put("tags",v.tags).put("previewText",v.previewText).put("authorized",v.authorized).put("protected",v.protectedVoice).put("favorite",v.favorite).put("createdAt",v.createdAt);}
    private Voice voiceFromJson(JSONObject o){Voice v=new Voice();v.id=optStr(o,"id","");v.kind=optStr(o,"kind","design");v.origin=optStr(o,"origin","user");v.name=optStr(o,"name","");v.description=optStr(o,"description","");v.value=optStr(o,"value","");v.sampleUri=optStr(o,"sampleUri","");v.previewUri=optStr(o,"previewUri","");v.language=optStr(o,"language","zh");v.gender=optStr(o,"gender","neutral");v.tags=optStr(o,"tags","");v.previewText=optStr(o,"previewText","");v.authorized=o.optBoolean("authorized");v.protectedVoice=o.optBoolean("protected");v.favorite=o.optBoolean("favorite");v.createdAt=o.optLong("createdAt",System.currentTimeMillis());return v;}
    private static String s(Cursor c,String column){int i=c.getColumnIndex(column);if(i<0||c.isNull(i))return"";return c.getString(i);}
    private static long l(Cursor c,String column){int i=c.getColumnIndex(column);return i<0||c.isNull(i)?0:c.getLong(i);}
}
