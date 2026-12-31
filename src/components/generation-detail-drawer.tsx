"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDownToLine, Check, Copy, RotateCcw, Waves, X } from "lucide-react";
import { AudioPlayer } from "@/components/audio-player";
import type { GenerationDto } from "@/lib/types";

function modeLabel(item: GenerationDto) {
  return item.mode === "preset" ? "官方预置" : item.mode === "design" ? "设计音色" : "克隆音色";
}

function modelLabel(model: string) {
  if (model.includes("merge")) return "多段混音合成";
  if (model.includes("voicedesign")) return "文本音色设计";
  if (model.includes("voiceclone")) return "授权声音克隆";
  if (model.includes("tts")) return "标准语音合成";
  return "语音合成引擎";
}

function originLabel(origin?: string, fallback?: string) {
  if (origin === "official") return "官方预置";
  if (origin === "builtin") return "内置设计";
  if (origin === "user") return "我的音色";
  return fallback || "未知";
}

function usageRows(usage: Record<string, unknown> | null) {
  if (!usage) return [];
  const labels: Record<string, string> = {
    prompt_tokens: "输入 Token",
    completion_tokens: "输出 Token",
    total_tokens: "总 Token",
    prompt_tokens_details: "输入明细",
    completion_tokens_details: "输出明细",
    audio_tokens: "音频",
    text_tokens: "文本",
    cached_tokens: "缓存",
  };
  const rows: Array<{ label: string; value: string }> = [];
  for (const [key, value] of Object.entries(usage)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "number") {
      rows.push({ label: labels[key] || key, value: value.toLocaleString("zh-CN") });
    } else if (typeof value === "object" && !Array.isArray(value)) {
      const parts = Object.entries(value as Record<string, unknown>)
        .filter(([, subVal]) => typeof subVal === "number" && subVal > 0)
        .map(([subKey, subVal]) => `${labels[subKey] || subKey} ${(subVal as number).toLocaleString("zh-CN")}`);
      if (parts.length) rows.push({ label: labels[key] || key, value: parts.join(" · ") });
    } else {
      rows.push({ label: labels[key] || key, value: String(value) });
    }
  }
  return rows;
}

export function GenerationDetailDrawer({
  detail,
  onClose,
  onCopyConfig,
  onRetry,
  onCopyError,
}: {
  detail: GenerationDto | null;
  onClose: () => void;
  onCopyConfig?: (item: GenerationDto) => void;
  onRetry?: (item: GenerationDto) => void;
  onCopyError?: (message: string) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const detailId = detail?.id ?? null;

  useEffect(() => {
    if (!detailId) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detailId]);

  if (!detail) return null;

  const detailUsage = usageRows(detail.usage || null);

  async function copyScript(item: GenerationDto) {
    if (!item.input.text) return;
    try {
      await navigator.clipboard.writeText(item.input.text);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((current) => (current === item.id ? null : current)), 1800);
    } catch {
      onCopyError?.("复制失败，请手动选中文本复制。");
    }
  }

  return (
    <div className="detail-backdrop" onMouseDown={onClose}>
      <aside
        className="detail-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="生成详情"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button ref={closeRef} type="button" className="drawer-close" onClick={onClose} aria-label="关闭详情">
          <X size={17} />
        </button>
        <span className="eyebrow">生成详情</span>
        <h2>{detail.voiceSnapshot?.name || modeLabel(detail)}</h2>
        {detail.audioUrl && <AudioPlayer src={detail.audioUrl} label="音频详情播放器" />}
        <div className="drawer-quick-actions">
          {detail.input.text && (
            <button type="button" className="button ghost compact-btn" onClick={() => void copyScript(detail)}>
              {copiedId === detail.id ? <Check size={14} /> : <Copy size={14} />}
              {copiedId === detail.id ? "已复制文本" : "复制文本"}
            </button>
          )}
          {onCopyConfig ? (
            <button
              type="button"
              className="button secondary compact-btn"
              onClick={() => {
                onCopyConfig(detail);
                onClose();
              }}
            >
              <Waves size={14} />复用配置到画布
            </button>
          ) : (
            detail.voiceSnapshot?.id && detail.voiceSnapshot.id !== "merged" && (
              <Link className="button secondary compact-btn" href={`/?panel=synthesis&voiceId=${encodeURIComponent(detail.voiceSnapshot.id)}`}>
                <Waves size={14} />用此音色创作
              </Link>
            )
          )}
          {onRetry && (
            <button
              type="button"
              className="button ghost compact-btn"
              onClick={() => {
                onRetry(detail);
                onClose();
              }}
            >
              <RotateCcw size={14} />重新生成
            </button>
          )}
          {detail.audioUrl && (
            <a className="button ghost compact-btn" href={`${detail.audioUrl}?download=1`} download>
              <ArrowDownToLine size={14} />下载音频
            </a>
          )}
        </div>
        <dl>
          <div>
            <dt>精确时间</dt>
            <dd>{new Date(detail.createdAt).toLocaleString("zh-CN", { dateStyle: "long", timeStyle: "medium" })}</dd>
          </div>
          <div>
            <dt>音色来源</dt>
            <dd>{originLabel(detail.voiceSnapshot?.origin, modeLabel(detail))}</dd>
          </div>
          <div>
            <dt>音频 / 生成时长</dt>
            <dd>
              {detail.durationMs ? `${(detail.durationMs / 1000).toFixed(2)} 秒` : "暂无"} /{" "}
              {detail.elapsedMs ? `${(detail.elapsedMs / 1000).toFixed(2)} 秒` : "暂无"}
            </dd>
          </div>
          <div>
            <dt>合成方式与格式</dt>
            <dd>
              {modelLabel(detail.model)} · {detail.format.toUpperCase()}
            </dd>
          </div>
          <div className="wide">
            <dt>导演指令 / 音色描述</dt>
            <dd>{"direction" in detail.input ? detail.input.direction || "无" : detail.input.description}</dd>
          </div>
          <div className="wide">
            <dt>完整文本稿</dt>
            <dd className="script-copy">{detail.input.text || "由模型生成试听文本"}</dd>
          </div>
          {detailUsage.length > 0 && (
            <div className="wide">
              <dt>用量统计</dt>
              <dd className="usage-list">
                {detailUsage.map((row) => (
                  <span key={row.label}>
                    {row.label}：<b>{row.value}</b>
                  </span>
                ))}
              </dd>
            </div>
          )}
          {detail.error && (
            <div className="wide">
              <dt>错误信息</dt>
              <dd className="script-copy">{detail.error}</dd>
            </div>
          )}
        </dl>
      </aside>
    </div>
  );
}
