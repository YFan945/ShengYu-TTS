import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { applyRoleTemplate, formatStructuredScript, inferRoleBaseDirection, parseDialogue, parseStructuredScript } from "@/lib/script-dialogue";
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

  it("支持 YAML Frontmatter + 剧本正文、简写头部与单句括号导演覆写，并可无损导出", () => {
    const voices = [
      { id: "v-bt", name: "冰糖" },
      { id: "v-bh", name: "白桦" },
      { id: "v-ml", name: "茉莉" },
    ];
    const yamlScript = [
      "---",
      "pause: 450ms",
      "voices:",
      "  旁白:",
      "    voice: 冰糖",
      "    direction: 温暖舒缓",
      "  旅人: 白桦 | 沉稳低沉",
      "  小女孩: 茉莉",
      "---",
      "",
      "旁白：海风吹过。",
      "旅人：渡轮靠岸了。",
      "小女孩：今天风真舒服！",
      "小女孩（压低声音）：快看那边！",
    ].join("\n");

    const parsed = parseStructuredScript(yamlScript, voices, "v-bt");
    expect(parsed.pauseMs).toBe(450);
    expect(parsed.roles).toHaveLength(3);
    expect(parsed.roles[0]).toMatchObject({ role: "旁白", voiceAssetId: "v-bt", autoMatched: true, direction: "温暖舒缓" });
    expect(parsed.roles[1]).toMatchObject({ role: "旅人", voiceAssetId: "v-bh", autoMatched: true, direction: "沉稳低沉" });
    expect(parsed.segments).toEqual([
      { role: "旁白", voiceAssetId: "v-bt", direction: "温暖舒缓", text: "海风吹过。" },
      { role: "旅人", voiceAssetId: "v-bh", direction: "沉稳低沉", text: "渡轮靠岸了。" },
      { role: "小女孩", voiceAssetId: "v-ml", direction: "", text: "今天风真舒服！" },
      { role: "小女孩", voiceAssetId: "v-ml", direction: "压低声音", text: "快看那边！" },
    ]);

    const shorthand = parseStructuredScript("旁白 = 冰糖 | 轻柔\n旅人：白桦\n\n旁白：开始。\n旅人：收到。", voices, "v-ml");
    expect(shorthand.segments).toEqual([
      { role: "旁白", voiceAssetId: "v-bt", direction: "轻柔", text: "开始。" },
      { role: "旅人", voiceAssetId: "v-bh", direction: "", text: "收到。" },
    ]);

    const exported = formatStructuredScript(
      parsed.segments.map((s, i) => ({ ...s, id: String(i), pauseMs: 450 })),
      voices,
      450,
    );
    expect(exported).toContain("pause: 450ms");
    expect(exported).toContain("voice: 冰糖");
    expect(exported).toContain("小女孩（压低声音）：快看那边！");
  });

  it("将全局角色导演词与每句括号提示词拼接，并能准确反推出全局默认导演词", () => {
    const voices = [
      { id: "v-bt", name: "冰糖" },
      { id: "v-sd", name: "苏打" },
    ];
    const script = [
      "---",
      "pause: 300ms",
      "voices:",
      "  林晚:",
      "    voice: 冰糖",
      "    direction: 青春清甜，自然口语化，语速轻快略带俏皮，像熟络的大学女同学日常聊天",
      "  陈屿:",
      "    voice: 苏打",
      "    direction: 明朗松弛的少年感，语速自然适中，带一点爱吐槽又靠谱的幽默感",
      "---",
      "",
      "林晚（小跑着追上来，略带喘气）：哎哎哎，陈屿！",
      "陈屿（回头，有些意外）：哟，林晚？",
      "林晚：别提了，刚刚选修课点名。",
      "陈屿：哈哈哈，老周的常规操作了。",
    ].join("\n");

    const parsed = parseStructuredScript(script, voices, "v-bt");
    expect(parsed.segments[0].direction).toBe(
      "青春清甜，自然口语化，语速轻快略带俏皮，像熟络的大学女同学日常聊天，小跑着追上来，略带喘气",
    );
    expect(parsed.segments[1].direction).toBe(
      "明朗松弛的少年感，语速自然适中，带一点爱吐槽又靠谱的幽默感，回头，有些意外",
    );
    expect(parsed.segments[2].direction).toBe(
      "青春清甜，自然口语化，语速轻快略带俏皮，像熟络的大学女同学日常聊天",
    );

    const linWanDirs = parsed.segments.filter((s) => s.role === "林晚").map((s) => s.direction);
    expect(inferRoleBaseDirection(linWanDirs)).toBe(
      "青春清甜，自然口语化，语速轻快略带俏皮，像熟络的大学女同学日常聊天",
    );

    const segObjs: ScriptSegment[] = parsed.segments.map((s, i) => ({ ...s, id: String(i), pauseMs: 300 }));
    const updated = applyRoleTemplate(
      segObjs,
      "林晚",
      "v-bt",
      "温柔明朗",
      "青春清甜，自然口语化，语速轻快略带俏皮，像熟络的大学女同学日常聊天",
    );
    expect(updated[0].direction).toBe("温柔明朗，小跑着追上来，略带喘气");
    expect(updated[2].direction).toBe("温柔明朗");

    // 原本没有全局导演词的角色新增全局导演词时，应保留单句括号提示词；空角色/带空格角色也能按旁白匹配。
    const noBaseSegments: ScriptSegment[] = [
      { id: "a", role: "小女孩", voiceAssetId: "v-bt", direction: "", text: "第一句", pauseMs: 300 },
      { id: "b", role: "小女孩 ", voiceAssetId: "v-bt", direction: "压低声音", text: "第二句", pauseMs: 300 },
      { id: "c", role: "", voiceAssetId: "v-bt", direction: "", text: "旁白句", pauseMs: 300 },
    ];
    const withGlobal = applyRoleTemplate(noBaseSegments, "小女孩", "v-sd", "清脆好奇");
    expect(withGlobal[0].direction).toBe("清脆好奇");
    expect(withGlobal[1].direction).toBe("清脆好奇，压低声音");
    const narratorUpdated = applyRoleTemplate(withGlobal, "旁白", "v-sd", "温暖舒缓");
    expect(narratorUpdated[2]).toMatchObject({ voiceAssetId: "v-sd", direction: "温暖舒缓" });

    // 仅更改角色音色（导演词不变）时，应保留各句自定义导演词不被覆盖。
    const customLines: ScriptSegment[] = [
      { id: "x", role: "旅人", voiceAssetId: "v-bt", direction: "温暖", text: "一", pauseMs: 300 },
      { id: "y", role: "旅人", voiceAssetId: "v-bt", direction: "激动", text: "二", pauseMs: 300 },
    ];
    const voiceOnly = applyRoleTemplate(customLines, "旅人", "v-sd", "温暖", "温暖");
    expect(voiceOnly[0]).toMatchObject({ voiceAssetId: "v-sd", direction: "温暖" });
    expect(voiceOnly[1]).toMatchObject({ voiceAssetId: "v-sd", direction: "激动" });
  });


  it("在导入前拒绝不支持的文件和超限的备份清单", async () => {
    const { restoreBackup } = await import("@/lib/workspace");
    const { MAX_BACKUP_MANIFEST_BYTES } = await import("@/lib/workspace-rules");
    await expect(restoreBackup(zipSync({ "manifest.json": strToU8("{}"), "notes.txt": strToU8("notes") })))
      .rejects.toThrow("备份包含不支持的条目");
    await expect(restoreBackup(zipSync({ "manifest.json": new Uint8Array(MAX_BACKUP_MANIFEST_BYTES + 1) })))
      .rejects.toThrow("备份解压大小超过限制");

    // 拒绝将 HTML/脚本伪装为音色样本导入（防存储型 XSS）
    const xssManifest = {
      version: 1,
      createdAt: Date.now(),
      tables: {
        projects: [],
        voices: [{ id: "v-xss", kind: "clone", name: "恶意", description: "", samplePath: "voices/evil.mp3", mimeType: "text/html", protected: false }],
        generations: [],
        consents: [],
      },
      files: ["voices/evil.mp3"],
    };
    await expect(restoreBackup(zipSync({
      "manifest.json": strToU8(JSON.stringify(xssManifest)),
      "files/voices/evil.mp3": strToU8("<script>alert(1)</script>"),
    }))).rejects.toThrow("不是有效的 MP3 或 WAV 音频");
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
