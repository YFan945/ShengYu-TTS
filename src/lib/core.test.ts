import { afterEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { detectAudioKind, validateCloneSample } from "@/lib/audio-validation";
import { pcm16ToWav, resolveDataPath, wavDurationMs } from "@/lib/storage";
import { buildMimoPayload, generateSpeech, readAudioStream } from "@/lib/mimo";
import { parseGenerationInput, FALLBACK_INPUT } from "@/lib/generation-input";
import { bulkActionSchema, cleanupActionSchema, type GenerationRequest } from "@/lib/types";
import { SYSTEM_VOICES } from "@/lib/voice-catalog";
import { isSafeBackupPath, trashPurgeAt, TRASH_RETENTION_MS } from "@/lib/workspace-rules";
import { cloneVoiceSignature, normalizeVoiceText } from "@/lib/voice-dedup";
import { DESKTOP_TOKEN_HEADER, hasValidDesktopToken, isTrustedSameOriginRequest, localApi } from "@/lib/request-security";
import { QueueCancelledError, Semaphore } from "@/lib/queue";
import { createRangeAudioResponse } from "@/lib/audio-response";
import { buildContentDisposition, buildReadableAudioFilename } from "@/lib/audio-filename";
import { concatWavBuffers } from "@/lib/wav-merge";
import { encodeWavAsMp3 } from "@/lib/mp3-encode";
import { decodeMp3ToWav } from "@/lib/mp3-decode";
import { splitLongTextIntoChunks } from "@/lib/script-dialogue";

describe("MiMo 请求映射", () => {
  it("将预置音色的导演指令放在 user、正文放在 assistant", () => {
    const request: GenerationRequest = { mode: "preset", text: "你好", direction: "温柔", voice: "冰糖", format: "wav" };
    expect(buildMimoPayload(request)).toMatchObject({ model: "mimo-v2.5-tts", messages: [{ role: "user", content: "温柔" }, { role: "assistant", content: "你好" }], audio: { voice: "冰糖", format: "wav" } });
  });

  it("音色设计开启优化时允许省略试听文本", () => {
    const request: GenerationRequest = { mode: "design", text: "", description: "年轻、清澈的男声", optimizeTextPreview: true, format: "mp3" };
    expect(buildMimoPayload(request)).toMatchObject({ model: "mimo-v2.5-tts-voicedesign", messages: [{ role: "user" }], audio: { optimize_text_preview: true } });
  });

  it("克隆模型要求 Data URL，流式格式强制为 pcm16", () => {
    const request: GenerationRequest = { mode: "clone", text: "测试", direction: "沉稳", voiceAssetId: "voice-1", format: "wav" };
    expect(buildMimoPayload(request, "data:audio/wav;base64,AAAA", true)).toMatchObject({ model: "mimo-v2.5-tts-voiceclone", stream: true, audio: { format: "pcm16", voice: "data:audio/wav;base64,AAAA" } });
    expect(() => buildMimoPayload(request)).toThrow("缺少克隆音色样本");
  });
});

describe("音频与文件安全", () => {
  it("通过文件签名识别 WAV 和 MP3", () => {
    expect(detectAudioKind(Buffer.from("RIFF0000WAVE"))?.mime).toBe("audio/wav");
    expect(detectAudioKind(Buffer.from("ID3foobar"))?.mime).toBe("audio/mpeg");
    expect(() => validateCloneSample(Buffer.from("not audio"))).toThrow("仅支持真实的 MP3 或 WAV");
  });

  it("将 PCM16 包装成标准 WAV", () => {
    const wav = pcm16ToWav(Buffer.from([0, 0, 1, 0]));
    expect(wav.subarray(0, 4).toString()).toBe("RIFF");
    expect(wav.subarray(8, 12).toString()).toBe("WAVE");
    expect(wav.readUInt32LE(40)).toBe(4);
    expect(wavDurationMs(pcm16ToWav(Buffer.alloc(48000)))).toBe(1000);
  });

  it("阻止数据目录穿越", () => {
    expect(() => resolveDataPath("../secret.txt")).toThrow("超出数据目录");
  });

  it("允许桌面应用的本机同源请求并拒绝外部来源", () => {
    const desktopRequest = new Request("http://localhost:3000/api/workspace/open", {
      method: "POST",
      headers: { origin: "http://127.0.0.1:3000", host: "localhost:3000" },
    });
    const externalRequest = new Request("http://localhost:3000/api/workspace/open", {
      method: "POST",
      headers: { origin: "https://example.com", host: "localhost:3000" },
    });
    expect(isTrustedSameOriginRequest(desktopRequest)).toBe(true);
    expect(isTrustedSameOriginRequest(externalRequest)).toBe(false);
  });
  it("在执行路由前验证来源，并为本地 API 设置同源资源策略", async () => {
    let called = 0;
    const handler = localApi(() => { called++; return Response.json({ ok: true }); });
    const local = "http://127.0.0.1:3000/api/workspace/backup";
    expect((await handler(new Request(local, { headers: { "sec-fetch-site": "cross-site" } }))).status).toBe(403);
    expect((await handler(new Request(local, { headers: { origin: "http://127.0.0.1:3001" } }))).status).toBe(403);
    expect((await handler(new Request(local, { headers: { host: "example.org", "x-forwarded-host": "127.0.0.1:3000" } }))).status).toBe(403);
    expect(called).toBe(0);
    const response = await handler(new Request(local));
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(called).toBe(1);
  });

});

describe("系统音色与本地数据规则", () => {
  it("提供 9 个官方预置和 12 个内置设计音色", () => {
    expect(SYSTEM_VOICES).toHaveLength(21);
    expect(SYSTEM_VOICES.filter((item) => item.kind === "preset")).toHaveLength(9);
    expect(SYSTEM_VOICES.filter((item) => item.kind === "design")).toHaveLength(12);
    expect(new Set(SYSTEM_VOICES.map((item) => item.id)).size).toBe(21);
  });

  it("回收站保留七天并拒绝备份路径穿越", () => {
    expect(trashPurgeAt(100)).toBe(100 + TRASH_RETENTION_MS);
    expect(isSafeBackupPath("audio/work.wav")).toBe(true);
    expect(isSafeBackupPath("../secret.txt")).toBe(false);
    expect(isSafeBackupPath("C:\\secret.txt")).toBe(false);
  });
});

describe("音色重复保存规则", () => {
  it("忽略首尾空格、连续空白和全角字符差异", () => {
    expect(normalizeVoiceText("  年轻　清澈\n女声  ")).toBe("年轻 清澈 女声");
  });

  it("相同样本和提示内容生成相同克隆音色签名", () => {
    const fields = { name: "我的声音", description: "纪录片", previewText: "你好" };
    expect(cloneVoiceSignature(Buffer.from("audio"), fields)).toBe(cloneVoiceSignature(Buffer.from("audio"), { ...fields, name: " 我的声音 " }));
    expect(cloneVoiceSignature(Buffer.from("other"), fields)).not.toBe(cloneVoiceSignature(Buffer.from("audio"), fields));
  });
});

describe("MiMo 响应集成", () => {
  let server: Server | undefined;
  afterEach(() => { server?.close(); delete process.env.MIMO_API_KEY; delete process.env.MIMO_API_BASE; });

  it("遇到 429 会退避重试并解析非流式 Base64", async () => {
    let requests = 0;
    server = createServer((req, res) => {
      if (req.url !== "/v1/chat/completions") return res.end();
      requests += 1;
      if (requests === 1) { res.writeHead(429); res.end("slow down"); return; }
      res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ choices: [{ message: { audio: { data: Buffer.from("audio").toString("base64") } } }], usage: { total_tokens: 3 } }));
    });
    server.listen(0, "127.0.0.1"); await once(server, "listening");
    const address = server.address(); if (!address || typeof address === "string") throw new Error("server failed");
    process.env.MIMO_API_KEY = "test"; process.env.MIMO_API_BASE = `http://127.0.0.1:${address.port}/v1`;
    const result = await generateSpeech({ mode: "preset", text: "测试", direction: "", voice: "冰糖", format: "wav" });
    expect(result.bytes.toString()).toBe("audio"); expect(requests).toBe(2);
  });


  it("不会跟随上游重定向发送 MiMo 凭据", async () => {
    let destinationCalls = 0;
    server = createServer((req, res) => {
      if (req.url === "/v1/chat/completions") {
        res.writeHead(302, { location: "/different-endpoint" });
      } else {
        destinationCalls += 1;
        res.writeHead(400);
      }
      res.end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("server failed");
    process.env.MIMO_API_KEY = "test";
    process.env.MIMO_API_BASE = "http://127.0.0.1:" + address.port + "/v1";
    await expect(generateSpeech({ mode: "preset", text: "测试", direction: "", voice: "冰糖", format: "wav" }))
      .rejects.toMatchObject({ status: 502 });
    expect(destinationCalls).toBe(0);
  });

  it("解析 SSE 中的音频块并忽略 DONE", async () => {
    const encoded = Buffer.from("pcm").toString("base64");
    const response = new Response(`data: ${JSON.stringify({ choices: [{ delta: { audio: { data: encoded } } }] })}\n\ndata: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream" } });
    const chunks: string[] = []; for await (const chunk of readAudioStream(response)) chunks.push(chunk);
    expect(chunks).toEqual([encoded]);
  });

  it("流结束时解析没有换行符的最后一个音频块", async () => {
    const first = Buffer.from("aa").toString("base64");
    const last = Buffer.from("bb").toString("base64");
    const line = (data: string) => `data: ${JSON.stringify({ choices: [{ delta: { audio: { data } } }] })}`;
    // 最后一段没有尾部换行，旧实现会整行丢弃。
    const response = new Response(`${line(first)}\n${line(last)}`, { headers: { "Content-Type": "text/event-stream" } });
    const chunks: string[] = []; for await (const chunk of readAudioStream(response)) chunks.push(chunk);
    expect(chunks).toEqual([first, last]);
  });
});

describe("请求校验与坏数据防御", () => {
  it("批量操作 schema 拒绝空列表、非法动作和畸形输入", () => {
    expect(bulkActionSchema.safeParse({ ids: ["a"], action: "trash" }).success).toBe(true);
    expect(bulkActionSchema.safeParse({ ids: [], action: "purge" }).success).toBe(false);
    expect(bulkActionSchema.safeParse({ ids: ["a"], action: "explode" }).success).toBe(false);
    expect(bulkActionSchema.safeParse(null).success).toBe(false);
    expect(bulkActionSchema.safeParse({ ids: Array.from({ length: 101 }, (_, i) => String(i)), action: "trash" }).success).toBe(false);
  });

  it("清理操作 schema 只接受已知动作", () => {
    expect(cleanupActionSchema.safeParse({ action: "previews" }).success).toBe(true);
    expect(cleanupActionSchema.safeParse({ action: "everything" }).success).toBe(false);
    expect(cleanupActionSchema.safeParse(undefined).success).toBe(false);
  });

  it("损坏的历史 input_json 会降级为占位请求而不是抛错", () => {
    expect(parseGenerationInput(null)).toEqual(FALLBACK_INPUT);
    expect(parseGenerationInput("not json")).toEqual(FALLBACK_INPUT);
    expect(parseGenerationInput(JSON.stringify({ mode: "unknown" }))).toEqual(FALLBACK_INPUT);
    const valid = JSON.stringify({ mode: "preset", text: "你好", voice: "冰糖", direction: "", format: "wav" });
    expect(parseGenerationInput(valid)).toMatchObject({ mode: "preset", text: "你好" });
  });

  it("启用 SHENGYU_DESKTOP_TOKEN 后拒绝外部浏览器直接访问本地接口", async () => {
    const prev = process.env.SHENGYU_DESKTOP_TOKEN;
    try {
      delete process.env.SHENGYU_DESKTOP_TOKEN;
      expect(hasValidDesktopToken(new Request("http://127.0.0.1:3000/api/settings"))).toBe(true);

      process.env.SHENGYU_DESKTOP_TOKEN = "secret-token-value-123456";
      const guarded = localApi(() => Response.json({ ok: true }));

      const missingRes = await guarded(new Request("http://127.0.0.1:3000/api/settings"));
      expect(missingRes.status).toBe(403);

      const wrongRes = await guarded(new Request("http://127.0.0.1:3000/api/settings", {
        headers: { [DESKTOP_TOKEN_HEADER]: "wrong-token" },
      }));
      expect(wrongRes.status).toBe(403);

      const validRes = await guarded(new Request("http://127.0.0.1:3000/api/settings", {
        headers: { [DESKTOP_TOKEN_HEADER]: "secret-token-value-123456" },
      }));
      expect(validRes.status).toBe(200);
    } finally {
      if (prev === undefined) delete process.env.SHENGYU_DESKTOP_TOKEN;
      else process.env.SHENGYU_DESKTOP_TOKEN = prev;
    }
  });
});

describe("生成队列", () => {
  it("超出并发上限且等待超时会抛出错误并唤醒后续等待者", async () => {
    const queue = new Semaphore(1);
    const release = await queue.acquire();
    const timeout = queue.acquire(30);
    await expect(timeout).rejects.toThrow("生成队列繁忙");
    // 超时者必须从等待队列移除：释放后应能让新任务立即获得许可。
    const next = queue.acquire(1000);
    release();
    const releaseNext = await next;
    releaseNext();
  });


  it("在释放时保留排队任务的并发名额", async () => {
    const queue = new Semaphore(1, 1);
    const releaseFirst = await queue.acquire();
    const second = queue.acquire();
    await expect(queue.acquire()).rejects.toThrow("队列繁忙");
    releaseFirst();
    let acquired = false;
    const third = queue.acquire().then((release) => { acquired = true; return release; });
    const releaseSecond = await second;
    expect(acquired).toBe(false);
    releaseSecond();
    const releaseThird = await third;
    expect(acquired).toBe(true);
    releaseThird();
  });

  it("重复释放许可保持幂等，不破坏并发上限", async () => {
    const queue = new Semaphore(1);
    const release1 = await queue.acquire();
    release1();
    release1(); // 重复释放应被忽略
    const release2 = await queue.acquire();
    const pending = queue.acquire(30);
    await expect(pending).rejects.toThrow("生成队列繁忙");
    release2();
  });

  it("排队期间客户端中止会立即退出队列且不影响后续任务", async () => {
    const queue = new Semaphore(1);
    const release1 = await queue.acquire();
    const controller = new AbortController();
    const waiting = queue.acquire(5000, controller.signal);
    controller.abort();
    await expect(waiting).rejects.toBeInstanceOf(QueueCancelledError);
    const next = queue.acquire(1000);
    release1();
    const releaseNext = await next;
    releaseNext();
  });
});

describe("音频 HTTP Range 响应", () => {
  const sample = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const options = { contentType: "audio/wav", cacheControl: "private, max-age=3600" };

  it("无 Range 请求头时返回完整 200 与 Accept-Ranges", async () => {
    const res = createRangeAudioResponse(new Request("http://localhost/audio"), sample, options);
    expect(res.status).toBe(200);
    expect(res.headers.get("Accept-Ranges")).toBe("bytes");
    expect(res.headers.get("Content-Length")).toBe("10");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(sample);
  });

  it("支持标准区间与后缀区间返回 206 Partial Content", async () => {
    const partial = createRangeAudioResponse(
      new Request("http://localhost/audio", { headers: { Range: "bytes=2-5" } }),
      sample,
      options,
    );
    expect(partial.status).toBe(206);
    expect(partial.headers.get("Content-Range")).toBe("bytes 2-5/10");
    expect(new Uint8Array(await partial.arrayBuffer())).toEqual(new Uint8Array([2, 3, 4, 5]));

    const suffix = createRangeAudioResponse(
      new Request("http://localhost/audio", { headers: { Range: "bytes=-3" } }),
      sample,
      options,
    );
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get("Content-Range")).toBe("bytes 7-9/10");
    expect(new Uint8Array(await suffix.arrayBuffer())).toEqual(new Uint8Array([7, 8, 9]));
  });

  it("越界 Range 返回 416 Range Not Satisfiable", () => {
    const res = createRangeAudioResponse(
      new Request("http://localhost/audio", { headers: { Range: "bytes=20-30" } }),
      sample,
      options,
    );
    expect(res.status).toBe(416);
    expect(res.headers.get("Content-Range")).toBe("bytes */10");
  });
});

describe("可读文件名与多段 WAV 拼接", () => {
  it("清理内联标签与非法路径字符并生成可读中文文件名与 RFC 5987 头", () => {
    const name = buildReadableAudioFilename({
      voiceName: "冰糖",
      text: "(唱歌)[轻笑]雨停以后/城市:醒来",
      createdAt: new Date("2026-12-24T08:00:00Z").getTime(),
      format: "wav",
    });
    expect(name).toBe("冰糖-雨停以后 城市 醒来-20261224.wav");
    const header = buildContentDisposition(name, true);
    expect(header).toContain("attachment;");
    expect(header).toContain("filename*=UTF-8''");
  });

  it("支持不同采样率 WAV 拼接并准确插入段间静默停顿", () => {
    // 16kHz 0.5s (8000 samples) + 500ms pause + 24kHz 0.5s (12000 samples) -> 24kHz 1.5s (36000 samples)
    const seg1 = pcm16ToWav(Buffer.alloc(16000), 16000);
    const seg2 = pcm16ToWav(Buffer.alloc(24000), 24000);
    const merged = concatWavBuffers([
      { bytes: seg1, pauseMs: 500 },
      { bytes: seg2, pauseMs: 500 },
    ], 24000);
    expect(wavDurationMs(merged)).toBe(1500);
  });

  it("非 WAV 音频在拼接时抛出清晰错误", () => {
    expect(() => concatWavBuffers([{ bytes: Buffer.from("ID3notwav"), pauseMs: 200 }])).toThrow("仅支持拼接 WAV");
  });

  it("支持将 MP3 片段解码为 WAV 并与 WAV 片段无缝拼接", async () => {
    const seg1Wav = pcm16ToWav(Buffer.alloc(24000 * 2 * 0.5), 24000);
    const seg1Mp3 = encodeWavAsMp3(seg1Wav);
    const decoded = await decodeMp3ToWav(seg1Mp3);
    const seg2Wav = pcm16ToWav(Buffer.alloc(24000 * 2 * 0.5), 24000);
    const merged = concatWavBuffers([
      { bytes: decoded, pauseMs: 300 },
      { bytes: seg2Wav, pauseMs: 0 },
    ], 24000);
    const duration = wavDurationMs(merged);
    expect(duration).toBeGreaterThanOrEqual(1150);
    expect(duration).toBeLessThanOrEqual(1550);
  });

  it("多段拼接时自动均衡高低音量的响度并在段首尾施加防爆音淡变", () => {
    const makeTone = (amplitude: number, sampleRate = 24000, seconds = 0.25) => {
      const len = Math.round(sampleRate * seconds);
      const pcm = Buffer.alloc(len * 2);
      for (let i = 0; i < len; i += 1) {
        const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude);
        pcm.writeInt16LE(sample, i * 2);
      }
      return pcm16ToWav(pcm, sampleRate);
    };
    const quiet = makeTone(2200);
    const loud = makeTone(22000);
    const merged = concatWavBuffers([
      { bytes: quiet, pauseMs: 100 },
      { bytes: loud, pauseMs: 0 },
    ], 24000);
    // 段首第 1 个样本经淡入应为 0（防爆音）
    expect(merged.readInt16LE(44)).toBe(0);
    // 较轻的第一段中段幅值应明显抬升，且不削波
    let seg1Peak = 0;
    for (let i = 1000; i < 4000; i += 1) {
      seg1Peak = Math.max(seg1Peak, Math.abs(merged.readInt16LE(44 + i * 2)));
    }
    expect(seg1Peak).toBeGreaterThan(4000);
    expect(seg1Peak).toBeLessThanOrEqual(32767);
  });

  it("能按段落与句末标点将长文本智能拆分为不超过上限的多段", () => {
    const longText = `${"第一段海风吹过灯塔。".repeat(25)}\n\n${"第二段渡轮靠岸了！".repeat(25)}`;
    const chunks = splitLongTextIntoChunks(longText, 120);
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(120);
    }
    expect(chunks.join("")).toBe(longText.replace(/\n+/g, ""));
  });

  it("拒绝私有内网、CGNAT、IPv6 ULA/映射地址、链路本地段、云元数据及 .localhost 域名作为 API Base URL", async () => {
    const { normalizeMimoBase } = await import("@/lib/mimo-base");
    for (const bad of [
      "https://[::]/v1",
      "https://[::1]/v1",
      "https://[::ffff:127.0.0.1]/v1",
      "https://[::ffff:169.254.169.254]/v1",
      "https://[::ffff:10.0.0.1]/v1",
      "https://[::ffff:192.168.1.1]/v1",
      "https://[fe90::1]/v1",
      "https://[fc00::1]/v1",
      "https://[fd12:3456::1]/v1",
      "https://[64:ff9b::7f00:1]/v1",
      "https://[64:ff9b:1::1]/v1",
      "https://[100::1]/v1",
      "https://[2001:db8::1]/v1",
      "https://[2002:7f00:1::]/v1",
      "https://10.0.0.1/v1",
      "https://172.16.0.1/v1",
      "https://192.0.0.1/v1",
      "https://192.0.2.1/v1",
      "https://192.168.1.1/v1",
      "https://198.18.0.1/v1",
      "https://198.51.100.1/v1",
      "https://203.0.113.1/v1",
      "https://100.64.0.1/v1",
      "https://100.100.100.200/v1",
      "https://0.1.2.3/v1",
      "https://localhost./v1",
      "https://sub.localhost/v1",
      "https://metadata.google.internal/v1",
      "https://metadata.goog/v1",
    ]) {
      expect(() => normalizeMimoBase(bad)).toThrow();
    }
    expect(normalizeMimoBase("https://api.xiaomimimo.com/v1/")).toBe("https://api.xiaomimimo.com/v1");
  });
});
