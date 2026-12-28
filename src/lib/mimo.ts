import "server-only";

import type { GenerationRequest } from "@/lib/types";

import { DEFAULT_MIMO_BASE, normalizeMimoBase } from "@/lib/mimo-base";

const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
const MAX_MODEL_RESPONSE_BYTES = 1024 * 1024;
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

export class MimoApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export function getMimoBase(): string {
  try {
    return normalizeMimoBase(process.env.MIMO_API_BASE || DEFAULT_MIMO_BASE, process.env.NODE_ENV === "test");
  } catch {
    throw new MimoApiError("MiMo Base URL 无效，请在设置中填写 HTTPS 地址。", 400);
  }
}

export function modelForMode(mode: GenerationRequest["mode"]): string {
  return mode === "preset"
    ? "mimo-v2.5-tts"
    : mode === "design"
      ? "mimo-v2.5-tts-voicedesign"
      : "mimo-v2.5-tts-voiceclone";
}

export function buildMimoPayload(request: GenerationRequest, cloneVoice?: string, stream = false) {
  const messages: Array<{ role: "user" | "assistant"; content: string }> = [];
  const audio: Record<string, string | boolean> = { format: stream ? "pcm16" : request.format };

  if (request.mode === "preset") {
    if (request.direction) messages.push({ role: "user", content: request.direction });
    messages.push({ role: "assistant", content: request.text });
    audio.voice = request.voice;
  } else if (request.mode === "design") {
    messages.push({ role: "user", content: request.description });
    if (request.text) messages.push({ role: "assistant", content: request.text });
    audio.optimize_text_preview = request.optimizeTextPreview;
  } else {
    if (!cloneVoice) throw new Error("缺少克隆音色样本");
    if (request.direction) messages.push({ role: "user", content: request.direction });
    messages.push({ role: "assistant", content: request.text });
    audio.voice = cloneVoice;
  }

  return { model: modelForMode(request.mode), messages, audio, ...(stream ? { stream: true } : {}) };
}

function friendlyError(status: number): string {
  const messages: Record<number, string> = {
    400: "请求参数不符合 MiMo 接口要求，请检查文本、音色和音频格式。",
    401: "MiMo API Key 无效或与当前 Base URL 不匹配。",
    402: "MiMo 账户余额或套餐额度不足。",
    403: "当前地区或 API Key 无权访问该模型。",
    421: "内容被安全策略拦截，请调整文本或音频样本。",
    429: "请求过于频繁或额度已用尽，请稍后重试。",
    500: "MiMo 服务暂时异常，平台已尝试重试。",
    503: "MiMo 当前负载较高，请稍后重试。",
  };
  return messages[status] || "MiMo 请求失败（" + status + "）。";
}

async function mimoFetch(path: string, init: RequestInit, externalSignal?: AbortSignal): Promise<Response> {
  const apiKey = process.env.MIMO_API_KEY;
  if (!apiKey) throw new MimoApiError("尚未配置 MIMO_API_KEY，请先在 .env.local 中设置。", 401);

  const base = getMimoBase();
  let lastError: MimoApiError | undefined;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    externalSignal?.throwIfAborted();
    const timeout = AbortSignal.timeout(180_000);
    const signal = externalSignal ? AbortSignal.any([externalSignal, timeout]) : timeout;
    let response: Response;
    try {
      response = await fetch(base + path, {
        ...init,
        signal,
        redirect: "manual",
        headers: { "Content-Type": "application/json", "api-key": apiKey },
      });
    } catch {
      externalSignal?.throwIfAborted();
      throw new MimoApiError(timeout.aborted ? "MiMo 请求超时。" : "无法连接 MiMo 服务。", 503);
    }
    if (response.ok) return response;
    void response.body?.cancel().catch(() => undefined);
    if (response.status >= 300 && response.status < 400) {
      throw new MimoApiError("MiMo 地址返回了重定向，请检查 Base URL。", 502);
    }
    lastError = new MimoApiError(friendlyError(response.status), response.status);
    if (!RETRYABLE.has(response.status) || attempt === 2) throw lastError;
    const delay = 450 * 2 ** attempt + Math.floor(Math.random() * 220);
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  throw lastError || new MimoApiError("无法连接 MiMo 服务。", 503);
}

async function* readLimitedBody(response: Response, maximum: number): AsyncGenerator<Uint8Array> {
  if (Number(response.headers.get("content-length")) > maximum) {
    void response.body?.cancel().catch(() => undefined);
    throw new MimoApiError("MiMo 响应超过大小限制。", 502);
  }
  if (!response.body) throw new MimoApiError("MiMo 响应没有内容。", 502);
  const reader = response.body.getReader();
  let total = 0;
  let complete = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) { complete = true; return; }
      total += value.byteLength;
      if (total > maximum) throw new MimoApiError("MiMo 响应超过大小限制。", 502);
      yield value;
    }
  } finally {
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function readMimoJson(response: Response, maximum = MAX_RESPONSE_BYTES): Promise<unknown> {
  const parts: Uint8Array[] = [];
  for await (const part of readLimitedBody(response, maximum)) parts.push(part);
  try { return JSON.parse(Buffer.concat(parts).toString("utf8")); }
  catch { throw new MimoApiError("MiMo 返回了无效的 JSON 响应。", 502); }
}

export async function generateSpeech(request: GenerationRequest, cloneVoice?: string, signal?: AbortSignal) {
  const response = await mimoFetch("/chat/completions", {
    method: "POST",
    body: JSON.stringify(buildMimoPayload(request, cloneVoice, false)),
  }, signal);
  const body = await readMimoJson(response) as {
    choices?: Array<{ message?: { audio?: { data?: string } } }>;
    usage?: Record<string, unknown>;
  };
  const data = body.choices?.[0]?.message?.audio?.data;
  if (!data) throw new MimoApiError("MiMo 返回成功，但响应中没有音频数据。", 502);
  return { bytes: Buffer.from(data, "base64"), usage: body.usage || null };
}

export async function openSpeechStream(request: GenerationRequest, cloneVoice?: string, signal?: AbortSignal): Promise<Response> {
  return mimoFetch("/chat/completions", {
    method: "POST",
    body: JSON.stringify(buildMimoPayload(request, cloneVoice, true)),
  }, signal);
}

export async function* readAudioStream(response: Response): AsyncGenerator<string> {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = await readMimoJson(response) as { choices?: Array<{ message?: { audio?: { data?: string } } }> };
    const data = body.choices?.[0]?.message?.audio?.data;
    if (data) yield data;
    return;
  }

  const decoder = new TextDecoder();
  let buffer = "";
  const parseLine = (line: string): string | null => {
    if (!line.startsWith("data:")) return null;
    const raw = line.slice(5).trim();
    if (!raw || raw === "[DONE]") return null;
    try {
      const chunk = JSON.parse(raw) as { choices?: Array<{ delta?: { audio?: { data?: string } } }> };
      return chunk.choices?.[0]?.delta?.audio?.data || null;
    } catch {
      // Ignore keep-alive or non-JSON SSE lines.
      return null;
    }
  };
  for await (const value of readLimitedBody(response, MAX_RESPONSE_BYTES)) {
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) { const data = parseLine(line); if (data) yield data; }
    if (buffer.length > 2 * 1024 * 1024) throw new MimoApiError("MiMo 流式消息超过大小限制。", 502);
  }
  buffer += decoder.decode();
  // 流结束时残留 buffer 里可能还有最后一行没有换行符的 data。
  if (buffer) { const data = parseLine(buffer); if (data) yield data; }
}

export async function checkMimoHealth() {
  const configured = Boolean(process.env.MIMO_API_KEY);
  if (!configured) return { configured: false, reachable: false, models: [], message: "未配置 MIMO_API_KEY" };
  try {
    const response = await mimoFetch("/models", { method: "GET" }, AbortSignal.timeout(8000));
    const body = await readMimoJson(response, MAX_MODEL_RESPONSE_BYTES) as { data?: Array<{ id: string }> };
    const wanted = new Set(["mimo-v2.5-tts", "mimo-v2.5-tts-voicedesign", "mimo-v2.5-tts-voiceclone"]);
    return {
      configured: true,
      reachable: true,
      models: (body.data || []).map((item) => item.id).filter((id) => wanted.has(id)),
      message: "MiMo API 可用",
    };
  } catch (error) {
    return { configured: true, reachable: false, models: [], message: error instanceof Error ? error.message : "连接失败" };
  }
}

