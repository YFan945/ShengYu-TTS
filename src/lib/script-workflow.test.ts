import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { applyRoleTemplate, parseDialogue } from "@/lib/script-dialogue";
import type { ScriptSegment } from "@/lib/types";

let dataRoot: string;

beforeAll(async () => {
  dataRoot = await mkdtemp(join(tmpdir(), "shengyu-script-test-"));
  vi.stubEnv("SHENGYU_DATA_DIR", dataRoot);
});

afterAll(async () => {
  const { db } = await import("@/lib/db");
  db.$client.close();
  vi.unstubAllEnvs();
  await rm(dataRoot, { recursive: true, force: true });
});

describe("多角色脚本", () => {
  it("识别中英文冒号、保留普通台词和 URL，只把受影响的角色音频标记为待生成", () => {
    const lines = parseDialogue("旁白：下雨了。\r\n角色甲: 快走。\nhttps://example.com\n旁白：天晴了。");
    expect(lines).toEqual([
      { role: "旁白", text: "下雨了。" }, { role: "角色甲", text: "快走。" },
      { text: "https://example.com" }, { role: "旁白", text: "天晴了。" },
    ]);
    const segments: ScriptSegment[] = lines.map((line, i) => ({
      ...line, id: String(i), voiceAssetId: i === 0 ? "new" : "old", direction: "", pauseMs: 300,
      generationId: "audio-" + i, audioUrl: "/audio/" + i,
    }));
    const result = applyRoleTemplate(segments, "旁白", "new", "");
    expect(result.slice(0, 3)).toEqual(segments.slice(0, 3));
    expect(result[3]).toMatchObject({ role: "旁白", voiceAssetId: "new", generationId: null, audioUrl: null });
  });


  it("在导入前拒绝不支持的文件和超限的备份清单", async () => {
    const { restoreBackup } = await import("@/lib/workspace");
    const { MAX_BACKUP_MANIFEST_BYTES } = await import("@/lib/workspace-rules");
    await expect(restoreBackup(zipSync({ "manifest.json": strToU8("{}"), "notes.txt": strToU8("notes") })))
      .rejects.toThrow("备份包含不支持的条目");
    await expect(restoreBackup(zipSync({ "manifest.json": new Uint8Array(MAX_BACKUP_MANIFEST_BYTES + 1) })))
      .rejects.toThrow("备份解压大小超过限制");
  });

  it("恢复 Android 备份并再次恢复 Web ZIP，项目中的分段、音色与音频保持关联", async () => {
    const { createBackup, restoreBackup } = await import("@/lib/workspace");
    const { db } = await import("@/lib/db");
    const { projects, voiceAssets, generations } = await import("@/lib/db/schema");
    const { pcm16ToWav } = await import("@/lib/storage");
    const clip = pcm16ToWav(Buffer.alloc(2400 * 2), 24000);
    const raw = {
      schemaVersion: 2,
      projects: [{ id: "source-project", title: "对白", voiceId: "source-voice", segmentsJson: JSON.stringify([
        { id: "one", role: "旁白", text: "你好", voiceAssetId: "source-voice", generationId: "first", pauseMs: 300, audioUri: "content://old" },
        { id: "two", role: "旁白", text: "再见", voiceAssetId: "source-voice", generationId: "second", pauseMs: 0 },
        { id: "missing", text: "缺失媒体", voiceAssetId: "system-preset-冰糖", generationId: "missing-media", audioUri: "content://old" },
      ]) }],
      voices: [{ id: "source-voice", kind: "design", name: "自定义", value: "温暖、舒缓" }],
      generations: [
        { id: "first", voiceId: "source-voice", projectId: "source-project", status: "completed", mode: "design", text: "你好", archiveAudioPath: "audio/first.wav" },
        { id: "second", voiceId: "source-voice", projectId: "source-project", status: "completed", mode: "design", text: "再见", archiveAudioPath: "audio/second.wav" },
        { id: "missing-media", voiceId: "source-voice", projectId: "source-project", status: "completed", mode: "design", archiveAudioPath: "audio/missing.wav" },
      ],
    };
    await restoreBackup(zipSync({ "manifest.json": strToU8(JSON.stringify(raw)), "audio/first.wav": clip, "audio/second.wav": clip }));
    await restoreBackup(await createBackup());
    const drafts = await db.select().from(projects);
    const audio = await db.select().from(generations);
    const voices = await db.select().from(voiceAssets);
    expect(drafts).toHaveLength(2);
    for (const draft of drafts) {
      const segments = JSON.parse(draft.segmentsJson || "[]");
      expect(voices.some((voice) => voice.id === draft.voiceAssetId && voice.kind === "design")).toBe(true);
      for (const segment of segments.slice(0, 2)) {
        expect(segment.voiceAssetId).toBe(draft.voiceAssetId);
        expect(segment.audioUrl).toBe("/api/generations/" + segment.generationId + "/audio");
        expect(segment).not.toHaveProperty("audioUri");
        expect(audio.find((item) => item.id === segment.generationId)).toMatchObject({
          projectId: draft.id, voiceAssetId: draft.voiceAssetId, audioPath: expect.any(String),
        });
      }
      expect(segments[2]).toMatchObject({ voiceAssetId: "system-preset-冰糖", generationId: null, audioUrl: null });
    }

    const { POST } = await import("@/app/api/generations/merge/route");
    const segments = JSON.parse(drafts[0].segmentsJson || "[]").slice(0, 2);
    const exportDraft = (format: string) => POST(new Request("http://localhost/api/generations/merge", {
      method: "POST", body: JSON.stringify({ projectId: drafts[0].id, format, segments }),
    }));
    const srt = await exportDraft("srt");
    expect(srt.status).toBe(200);
    expect(await srt.text()).toContain("00:00:00,400 --> 00:00:00,500\r\n再见");
    for (const format of ["wav", "mp3"]) {
      const result = await exportDraft(format);
      expect(result.status).toBe(201);
      const generation = await result.json();
      expect(generation).toMatchObject({ format, status: "completed", durationMs: 500 });
      const { readDataFile } = await import("@/lib/storage");
      const { getGeneration } = await import("@/lib/generation-store");
      const row = await getGeneration(generation.id);
      const bytes = await readDataFile(row!.audioPath!);
      expect(format === "wav" ? bytes.subarray(0, 4).toString() : bytes[0]).toBe(format === "wav" ? "RIFF" : 255);
    }
  });
});
