"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  Check,
  Combine,
  Copy,
  FileText,
  GripVertical,
  LoaderCircle,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  AI_SCRIPT_PROMPT_TEMPLATE,
  SAMPLE_STRUCTURED_SCRIPT,
  applyRoleTemplate,
  extractLocalDirection,
  formatStructuredScript,
  inferRoleBaseDirection,
  parseStructuredScript,
} from "@/lib/script-dialogue";
import { useAudioDock } from "@/components/audio-dock-provider";
import { VoicePreviewButton } from "@/components/voice-preview-button";
import type { ScriptSegment, VoiceAssetDto } from "@/lib/types";

export interface RoleSummary {
  role: string;
  voiceAssetId: string;
  direction: string;
  count: number;
}

export function computeRoleSummaries(segments: ScriptSegment[]): RoleSummary[] {
  const grouped = new Map<string, { voiceCounts: Map<string, number>; directions: string[]; count: number }>();
  for (const seg of segments) {
    const role = (seg.role || "旁白").trim() || "旁白";
    let existing = grouped.get(role);
    if (!existing) {
      existing = { voiceCounts: new Map(), directions: [], count: 0 };
      grouped.set(role, existing);
    }
    if (seg.voiceAssetId) {
      existing.voiceCounts.set(seg.voiceAssetId, (existing.voiceCounts.get(seg.voiceAssetId) || 0) + 1);
    }
    existing.directions.push(seg.direction);
    existing.count += 1;
  }
  return Array.from(grouped.entries()).map(([role, data]) => {
    let primaryVoiceId = "";
    let maxCount = 0;
    for (const [vid, cnt] of data.voiceCounts.entries()) {
      if (cnt > maxCount) {
        maxCount = cnt;
        primaryVoiceId = vid;
      }
    }
    return {
      role,
      voiceAssetId: primaryVoiceId,
      direction: inferRoleBaseDirection(data.directions),
      count: data.count,
    };
  });
}

/**
 * 左侧面板专用的「角色音色与导演表」+「生成格式」+「默认段间停顿」
 * 仅在多段脚本模式显示于左栏，彻底消除与单段设置栏、分镜卡片之间的重复。
 */
export function RoleCastPanel({
  segments,
  voices,
  format,
  defaultPauseMs,
  busy,
  onFormatChange,
  onDefaultPauseChange,
  onChange,
}: {
  segments: ScriptSegment[];
  voices: VoiceAssetDto[];
  format: "wav" | "mp3";
  defaultPauseMs: number;
  busy: boolean;
  onFormatChange: (format: "wav" | "mp3") => void;
  onDefaultPauseChange: (ms: number) => void;
  onChange: (next: ScriptSegment[]) => void;
}) {
  const roleSummaries = useMemo(() => computeRoleSummaries(segments), [segments]);

  return (
    <div className="panel-body-stack">
      <div className="inspector-block">
        <div className="inspector-block-head">
          <span>角色音色与导演表 ({roleSummaries.length})</span>
          <small className="head-note">修改同步该角色全段</small>
        </div>
        {roleSummaries.length === 0 ? (
          <div className="cast-empty-hint">
            导入或新增多段脚本后，所有角色会自动汇聚在此处统一配置声音与导演提示词。
          </div>
        ) : (
          <div className="cast-vertical-list">
            {roleSummaries.map((item) => {
              const matchedVoice = voices.find((v) => v.id === item.voiceAssetId);
              return (
                <div key={item.role} className="cast-card">
                  <div className="cast-card-top">
                    <span className="cast-role-badge">{item.role}</span>
                    <small>{item.count} 段</small>
                    <select
                      aria-label={`${item.role}的音色`}
                      disabled={busy}
                      value={matchedVoice ? item.voiceAssetId : ""}
                      onChange={(e) => onChange(applyRoleTemplate(segments, item.role, e.target.value, item.direction, item.direction))}
                    >
                      <option value="" disabled>请选择音色</option>
                      {voices.map((voice) => (
                        <option key={voice.id} value={voice.id}>{voice.name}</option>
                      ))}
                    </select>
                    {matchedVoice && <VoicePreviewButton voiceId={matchedVoice.id} initialUrl={matchedVoice.previewAudioUrl} compact />}
                  </div>
                  <input
                    className="cast-direction-input"
                    aria-label={`${item.role}的导演提示词`}
                    placeholder="角色整体导演提示词（情绪、语速、气质）…"
                    maxLength={4000}
                    disabled={busy}
                    value={item.direction}
                    onChange={(e) => onChange(applyRoleTemplate(segments, item.role, item.voiceAssetId, e.target.value, item.direction))}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="inspector-block bordered">
        <div className="inspector-block-head">
          <span>生成格式</span>
        </div>
        <div className="format-grid">
          <button type="button" disabled={busy} className={format === "wav" ? "format-card active" : "format-card"} onClick={() => onFormatChange("wav")}>
            <strong>WAV 无损</strong>
            <small>母带级 · 24kHz</small>
          </button>
          <button type="button" disabled={busy} className={format === "mp3" ? "format-card active" : "format-card"} onClick={() => onFormatChange("mp3")}>
            <strong>MP3 轻量</strong>
            <small>便于分享传播</small>
          </button>
        </div>
      </div>

      <div className="inspector-block bordered">
        <div className="inspector-block-head">
          <span>默认段间停顿</span>
        </div>
        <div className="pause-chip-grid">
          {[0, 200, 300, 500, 800, 1200].map((ms) => (
            <button
              key={ms}
              type="button"
              disabled={busy}
              className={defaultPauseMs === ms ? "preset-chip active" : "preset-chip"}
              onClick={() => {
                onDefaultPauseChange(ms);
                onChange(segments.map((seg) => ({ ...seg, pauseMs: ms })));
              }}
            >
              {ms === 0 ? "无停顿" : `${ms}ms`}
            </button>
          ))}
        </div>
        <p className="helper-text">每段台词默认继承上方角色音色、导演提示词与默认停顿；若某一句需要临时变调，可点该段右侧「微调」单独覆写。</p>
      </div>
    </div>
  );
}

export function ScriptSegmentsEditor({
  segments,
  onChange,
  voices,
  defaultVoiceId,
  defaultDirection,
  sourceScript,
  format = "wav",
  generationFormats,
  defaultPauseMs,
  onDefaultPauseChange,
  generatingId,
  batchRunning,
  merging,
  onGenerateSegment,
  onGenerateAll,
  onMergeAll,
  failures,
  batchProgress,
  onStopBatch,
  onRetryFailed,
  locked,
}: {
  segments: ScriptSegment[];
  onChange: (next: ScriptSegment[]) => void;
  voices: VoiceAssetDto[];
  defaultVoiceId: string;
  defaultDirection: string;
  sourceScript: string;
  format?: "wav" | "mp3";
  generationFormats?: Record<string, string>;
  defaultPauseMs: number;
  onDefaultPauseChange: (ms: number) => void;
  generatingId: string | null;
  batchRunning: boolean;
  merging: boolean;
  onGenerateSegment: (segment: ScriptSegment) => Promise<void>;
  onGenerateAll: () => Promise<void>;
  onMergeAll: (format: "wav" | "mp3" | "srt") => Promise<void>;
  failures: Record<string, string>;
  batchProgress: string;
  onStopBatch: () => void;
  onRetryFailed: () => Promise<void>;
  locked: boolean;
}) {
  const dock = useAudioDock();
  const [importOpen, setImportOpen] = useState(false);
  const [importRaw, setImportRaw] = useState(SAMPLE_STRUCTURED_SCRIPT);
  const [voiceOverrides, setVoiceOverrides] = useState<Record<string, string>>({});
  const [directionOverrides, setDirectionOverrides] = useState<Record<string, string>>({});
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [dragArmedId, setDragArmedId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const autoScrollVelocity = useRef(0);
  const autoScrollRaf = useRef<number | null>(null);

  function stopDragAutoScroll() {
    autoScrollVelocity.current = 0;
    if (autoScrollRaf.current !== null) {
      window.cancelAnimationFrame(autoScrollRaf.current);
      autoScrollRaf.current = null;
    }
  }

  function updateDragAutoScroll(clientY: number) {
    const container = scrollBodyRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const edgeZone = 76;
    const maxSpeed = 16;
    let velocity = 0;
    if (clientY < rect.top + edgeZone) {
      const ratio = Math.min(1, (rect.top + edgeZone - clientY) / edgeZone);
      velocity = -Math.max(3, Math.round(ratio * maxSpeed));
    } else if (clientY > rect.bottom - edgeZone) {
      const ratio = Math.min(1, (clientY - (rect.bottom - edgeZone)) / edgeZone);
      velocity = Math.max(3, Math.round(ratio * maxSpeed));
    }
    autoScrollVelocity.current = velocity;
    if (velocity !== 0 && autoScrollRaf.current === null) {
      const step = () => {
        const el = scrollBodyRef.current;
        if (!el || autoScrollVelocity.current === 0) {
          autoScrollRaf.current = null;
          return;
        }
        el.scrollTop += autoScrollVelocity.current;
        autoScrollRaf.current = window.requestAnimationFrame(step);
      };
      autoScrollRaf.current = window.requestAnimationFrame(step);
    } else if (velocity === 0) {
      stopDragAutoScroll();
    }
  }

  useEffect(() => () => stopDragAutoScroll(), []);

  const missing = segments.flatMap((segment, index) => segment.generationId && segment.audioUrl ? [] : [index + 1]);
  const readyCount = segments.length - missing.length;
  const pendingCount = segments.filter((seg) => seg.text.trim() && !(seg.generationId && seg.audioUrl)).length;
  const failureCount = segments.filter((seg) => seg.text.trim() && failures[seg.id]).length;
  const busy = Boolean(generatingId) || batchRunning || merging || locked;
  const exportDisabled = busy || missing.length > 0 || readyCount < 2 || readyCount > 100;

  const roleMap = useMemo(() => {
    const map = new Map<string, RoleSummary>();
    for (const r of computeRoleSummaries(segments)) map.set(r.role, r);
    return map;
  }, [segments]);

  const parsedPreview = useMemo(
    () =>
      parseStructuredScript(importRaw, voices, defaultVoiceId, defaultDirection, {
        voiceByRole: voiceOverrides,
        directionByRole: directionOverrides,
      }),
    [importRaw, voices, defaultVoiceId, defaultDirection, voiceOverrides, directionOverrides],
  );

  function toggleOverride(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function reorderSegment(fromId: string, toId: string) {
    if (!fromId || !toId || fromId === toId) return;
    const fromIndex = segments.findIndex((s) => s.id === fromId);
    const toIndex = segments.findIndex((s) => s.id === toId);
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;
    const next = [...segments];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    onChange(next);
  }

  function openImportModal() {
    setVoiceOverrides({});
    setDirectionOverrides({});
    setImportOpen(true);
  }

  function handleImportFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setImportRaw(String(reader.result || ""));
      setVoiceOverrides({});
      setDirectionOverrides({});
    };
    reader.readAsText(file);
  }

  function commitImport(replace: boolean) {
    if (!parsedPreview.segments.length) return;
    const targetPause = parsedPreview.pauseMs ?? defaultPauseMs;
    if (parsedPreview.pauseMs !== undefined) onDefaultPauseChange(parsedPreview.pauseMs);
    const created: ScriptSegment[] = parsedPreview.segments.map((item) => ({
      id: crypto.randomUUID(),
      role: item.role,
      voiceAssetId: item.voiceAssetId,
      direction: item.direction,
      text: item.text,
      pauseMs: targetPause,
    }));
    onChange(replace ? created : [...segments, ...created]);
    setImportOpen(false);
  }

  function exportStructuredMarkdown() {
    if (!segments.length) return;
    const markdown = formatStructuredScript(segments, voices, defaultPauseMs);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `shengyu-script-${new Date().toISOString().slice(0, 10)}.md`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyAiPrompt() {
    try {
      await navigator.clipboard.writeText(AI_SCRIPT_PROMPT_TEMPLATE);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    } catch { /* ignore */ }
  }

  function addSegment() {
    const firstRole = Array.from(roleMap.values())[0];
    const next: ScriptSegment = {
      id: crypto.randomUUID(),
      role: firstRole?.role || "旁白",
      voiceAssetId: firstRole?.voiceAssetId || defaultVoiceId || voices[0]?.id || "",
      direction: firstRole?.direction ?? defaultDirection,
      text: "",
      pauseMs: defaultPauseMs,
    };
    onChange([...segments, next]);
  }

  function splitFromScript() {
    const chunks = sourceScript
      .split(/\r?\n\s*\r?\n+/)
      .map((item) => item.trim())
      .filter(Boolean);
    const fallbackChunks = chunks.length > 1
      ? chunks
      : sourceScript.split(/\r?\n+/).map((item) => item.trim()).filter(Boolean);
    if (!fallbackChunks.length) return;
    const next = fallbackChunks.map((chunk) => ({
      id: crypto.randomUUID(),
      role: "旁白",
      voiceAssetId: defaultVoiceId || voices[0]?.id || "",
      direction: defaultDirection,
      text: chunk,
      pauseMs: defaultPauseMs,
    }));
    onChange(next);
  }

  function updateSegment(id: string, patch: Partial<ScriptSegment>, invalidateAudio = false) {
    onChange(segments.map((seg) => {
      if (seg.id !== id) return seg;
      return {
        ...seg,
        ...patch,
        ...(invalidateAudio ? { generationId: null, audioUrl: null } : {}),
      };
    }));
  }

  function changeSegmentRole(seg: ScriptSegment, nextRole: string) {
    const clean = nextRole.trim();
    const template = clean ? roleMap.get(clean) : undefined;
    if (template) {
      updateSegment(
        seg.id,
        { role: nextRole, voiceAssetId: template.voiceAssetId, direction: template.direction },
        seg.voiceAssetId !== template.voiceAssetId || seg.direction !== template.direction,
      );
    } else {
      updateSegment(seg.id, { role: nextRole });
    }
  }

  function moveSegment(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= segments.length) return;
    const copy = [...segments];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onChange(copy);
  }

  function removeSegment(id: string) {
    onChange(segments.filter((seg) => seg.id !== id));
  }

  const totalPreviewChars = parsedPreview.segments.reduce((sum, item) => sum + item.text.length, 0);

  return (
    <div className="segments-workbench">
      {/* Compact Top Toolbar (No Cast Bar here — Cast lives cleanly in the Left Panel!) */}
      <div className="segments-bar">
        <div className="segments-bar-group">
          <button type="button" className="button primary compact-btn" disabled={busy} onClick={openImportModal}>
            <Upload size={14} />导入长文本脚本
          </button>
          <button type="button" className="button ghost compact-btn" onClick={addSegment} disabled={busy}>
            <Plus size={14} />新增段落
          </button>
          <button
            type="button"
            className="button ghost compact-btn"
            onClick={splitFromScript}
            disabled={busy || !sourceScript.trim()}
            title="将单段播报文本按空行拆分为多段"
          >
            <Scissors size={14} />从单段拆分
          </button>
        </div>
        {segments.length > 0 && (
          <div className="segments-bar-group">
            <button
              type="button"
              className="button ghost compact-btn"
              onClick={exportStructuredMarkdown}
              title="导出为 YAML Frontmatter + 剧本正文 (.md)"
            >
              <ArrowDownToLine size={14} />导出 .md
            </button>
            <button
              type="button"
              className="button ghost compact-btn"
              disabled={exportDisabled}
              onClick={() => void onMergeAll("srt")}
              title={exportDisabled ? "所有段落完成生成后可导出时间轴字幕 (.srt)" : "导出时间轴字幕 (.srt)"}
            >
              <ArrowDownToLine size={14} />导出 .srt
            </button>
          </div>
        )}
      </div>

      {/* Status notices */}
      {(batchProgress || (missing.length > 0 && segments.length > 0) || segments.length > 100) && (
        <div className="segments-notices" role="status">
          {batchProgress && <span>{batchProgress}</span>}
          {!batchProgress && missing.length > 0 && segments.length > 0 && (
            <span>还有 {missing.length} 段待生成（第 {missing.slice(0, 6).join("、")}{missing.length > 6 ? "…" : ""} 段）</span>
          )}
          {segments.length > 100 && <span>一次最多拼接导出 100 段。</span>}
        </div>
      )}

      {/* Clean Screenplay-Style Dialogue List (Overrides collapsed by default to avoid repetition!) */}
      <div
        ref={scrollBodyRef}
        className="segments-scroll-body"
        onDragOver={(e) => {
          if (!draggingId) return;
          e.preventDefault();
          updateDragAutoScroll(e.clientY);
        }}
        onDrop={() => stopDragAutoScroll()}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            stopDragAutoScroll();
          }
        }}
      >
        {!segments.length ? (
          <div className="segments-empty">
            <FileText size={26} />
            <strong>还没有多段脚本</strong>
            <span>点击上方「导入长文本脚本」直接粘贴整篇多角色剧本（支持 YAML Frontmatter 与简写角色头），或手动新增段落。</span>
            <button type="button" className="button primary compact-btn" onClick={openImportModal}>
              <Upload size={14} />导入长文本脚本
            </button>
          </div>
        ) : (
          <div className="segment-list">
            {segments.map((seg, index) => {
              const isGenerating = generatingId === seg.id;
              const isReady = Boolean(seg.generationId && seg.audioUrl);
              const roleKey = (seg.role || "旁白").trim() || "旁白";
              const roleTpl = roleMap.get(roleKey);
              const voiceObj = voices.find((v) => v.id === seg.voiceAssetId);
              const hasCustomVoice = Boolean(roleTpl && seg.voiceAssetId !== roleTpl.voiceAssetId);
              const localDirCue = roleTpl ? extractLocalDirection(seg.direction, roleTpl.direction) : "";
              const hasCustomDir = Boolean(localDirCue);
              const hasCustomPause = seg.pauseMs !== defaultPauseMs;
              const hasOverride = hasCustomVoice || hasCustomDir || hasCustomPause;
              const isExpanded = Boolean(expandedIds[seg.id]);
              const isDockPlaying = Boolean(seg.generationId && dock.track?.id === seg.generationId && dock.playing);

              return (
                <article
                  key={seg.id}
                  className={`segment-card${isReady ? " ready" : ""}${draggingId === seg.id ? " dragging" : ""}${dragOverId === seg.id && draggingId !== seg.id ? " drag-over" : ""}`}
                  draggable={!busy && dragArmedId === seg.id}
                  onDragStart={(e) => {
                    if (dragArmedId !== seg.id) {
                      e.preventDefault();
                      return;
                    }
                    setDraggingId(seg.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", seg.id);
                  }}
                  onDragOver={(e) => {
                    if (!draggingId) return;
                    e.preventDefault();
                    updateDragAutoScroll(e.clientY);
                    if (draggingId === seg.id) return;
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverId !== seg.id) setDragOverId(seg.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverId === seg.id) setDragOverId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    stopDragAutoScroll();
                    const sourceId = draggingId || e.dataTransfer.getData("text/plain");
                    reorderSegment(sourceId, seg.id);
                    setDragArmedId(null);
                    setDraggingId(null);
                    setDragOverId(null);
                  }}
                  onDragEnd={() => {
                    stopDragAutoScroll();
                    setDragArmedId(null);
                    setDraggingId(null);
                    setDragOverId(null);
                  }}
                >
                  <div className="segment-head">
                    <span
                      className="seg-drag-handle"
                      title="按住此处拖拽调整段落顺序"
                      aria-hidden="true"
                      onPointerDown={() => { if (!busy) setDragArmedId(seg.id); }}
                      onPointerUp={() => setDragArmedId(null)}
                    >
                      <GripVertical size={13} />
                    </span>
                    <span className="segment-index">#{index + 1}</span>
                    <input
                      className="segment-role-input"
                      aria-label={`第 ${index + 1} 段角色`}
                      value={seg.role || ""}
                      disabled={busy}
                      placeholder="角色名"
                      maxLength={24}
                      onChange={(e) => changeSegmentRole(seg, e.target.value)}
                    />
                    <span className="seg-meta-summary">
                      <em>{voiceObj?.name || "未选音色"}</em>
                      {hasCustomDir && (
                        <b className="seg-override-pill" title={seg.direction}>单句补充：{localDirCue.slice(0, 16)}{localDirCue.length > 16 ? "…" : ""}</b>
                      )}
                      {hasCustomPause && <b className="seg-override-pill">{seg.pauseMs}ms</b>}
                    </span>
                    <div className="segment-order-btns">
                      <button
                        type="button"
                        className={isExpanded || hasOverride ? "seg-tune-btn active" : "seg-tune-btn"}
                        onClick={() => toggleOverride(seg.id)}
                        title="单独微调本句的音色、导演提示词或停顿时长"
                        aria-expanded={isExpanded}
                      >
                        <SlidersHorizontal size={12} />
                        <span>{isExpanded ? "收起" : "微调"}</span>
                      </button>
                      {isReady && seg.audioUrl && (
                        <button
                          type="button"
                          className={isDockPlaying ? "seg-play-pill active" : "seg-play-pill"}
                          onClick={() =>
                            dock.playTrack({
                              id: seg.generationId!,
                              title: `#${index + 1} ${roleKey}`,
                              subtitle: voiceObj?.name || "分段音频",
                              src: seg.audioUrl!,
                              format: (seg.generationId && generationFormats?.[seg.generationId]) || format,
                              downloadUrl: `${seg.audioUrl}?download=1`,
                            })
                          }
                          title={isDockPlaying ? "暂停试听" : "在底部播放栏试听本段"}
                        >
                          {isDockPlaying ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
                          <span>试听</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="seg-gen-pill"
                        disabled={busy || !seg.voiceAssetId || !seg.text.trim()}
                        onClick={() => void onGenerateSegment(seg)}
                        title={isReady ? "重新生成本段" : "生成本段音频"}
                      >
                        {isGenerating ? <LoaderCircle className="spin" size={12} /> : isReady ? <RotateCcw size={12} /> : <Sparkles size={12} />}
                        <span>{isGenerating ? "生成中" : isReady ? "重生成" : "生成"}</span>
                      </button>
                      <button type="button" disabled={busy || index === 0} onClick={() => moveSegment(index, -1)} aria-label="上移段落" title="上移">
                        <ArrowUp size={13} />
                      </button>
                      <button type="button" disabled={busy || index === segments.length - 1} onClick={() => moveSegment(index, 1)} aria-label="下移段落" title="下移">
                        <ArrowDown size={13} />
                      </button>
                      <button type="button" disabled={busy} onClick={() => removeSegment(seg.id)} aria-label="删除段落" title="删除">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {/* On-demand per-line override drawer (hidden by default so cards stay clean!) */}
                  {isExpanded && (
                    <div className="segment-override-drawer">
                      <label className="seg-override-field">
                        <span>本句音色</span>
                        <select
                          aria-label={`第 ${index + 1} 段音色`}
                          disabled={busy}
                          value={voiceObj ? seg.voiceAssetId : ""}
                          onChange={(e) => updateSegment(seg.id, { voiceAssetId: e.target.value }, true)}
                        >
                          <option value="" disabled>请选择音色</option>
                          {voices.map((voice) => (
                            <option key={voice.id} value={voice.id}>{voice.name}</option>
                          ))}
                        </select>
                      </label>
                      <label className="seg-override-field pause">
                        <span>句尾停顿 (ms)</span>
                        <input
                          type="number"
                          disabled={busy}
                          min={0}
                          max={5000}
                          step={50}
                          value={seg.pauseMs}
                          onChange={(e) => updateSegment(seg.id, { pauseMs: Math.max(0, Math.min(5000, Number(e.target.value) || 0)) })}
                        />
                      </label>
                      <label className="seg-override-field wide">
                        <span>本句导演提示词（覆写角色默认）</span>
                        <input
                          value={seg.direction}
                          disabled={busy}
                          maxLength={4000}
                          onChange={(e) => updateSegment(seg.id, { direction: e.target.value }, true)}
                          placeholder="例如：压低声音、语速加快、略带紧张感…"
                        />
                      </label>
                    </div>
                  )}

                  <textarea
                    className="segment-text"
                    value={seg.text}
                    disabled={busy}
                    maxLength={16000}
                    rows={2}
                    onChange={(e) => updateSegment(seg.id, { text: e.target.value }, true)}
                    placeholder={`输入第 ${index + 1} 段台词或播报文本`}
                  />
                  {failures[seg.id] && <p className="version-error" role="alert">{failures[seg.id]}</p>}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Sticky Batch Generate & Merge Export Footer */}
      <div className="segments-footer">
        <div className="segments-bar-group">
          <button type="button" className="button primary compact-btn" disabled={busy || pendingCount === 0} onClick={() => void onGenerateAll()}>
            {batchRunning ? <LoaderCircle className="spin" size={14} /> : <Sparkles size={14} />}
            {batchRunning ? "正在批量生成…" : `批量生成未完成 (${pendingCount})`}
          </button>
          {batchRunning && (
            <button type="button" className="button ghost compact-btn" onClick={onStopBatch}>立即停止</button>
          )}
          {failureCount > 0 && (
            <button type="button" className="button ghost compact-btn" disabled={busy} onClick={() => void onRetryFailed()}>
              重试失败 ({failureCount})
            </button>
          )}
        </div>
        <div className="segments-bar-group">
          <span className="export-hint">合成完整音频:</span>
          <button type="button" className="button ghost compact-btn" disabled={exportDisabled} onClick={() => void onMergeAll("wav")}>
            {merging ? <LoaderCircle className="spin" size={14} /> : <Combine size={14} />}WAV
          </button>
          <button type="button" className="button ghost compact-btn" disabled={exportDisabled} onClick={() => void onMergeAll("mp3")}>
            MP3
          </button>
        </div>
      </div>

      {/* Long-Text Structured Multi-Role Script Import Modal */}
      {importOpen && (
        <div className="modal-backdrop" onMouseDown={() => setImportOpen(false)}>
          <div className="modal-panel wide-modal" role="dialog" aria-modal="true" aria-label="导入长文本多角色脚本" onMouseDown={(e) => e.stopPropagation()}>
            <header className="modal-head">
              <div>
                <h2>导入长文本多角色脚本</h2>
                <p>支持标准 YAML Frontmatter（<code>---</code> 头部声明角色音色与导演指令）及简写（<code>旁白 = 冰糖 | 温暖</code>），正文按 <code>角色：台词</code> 自动分段。</p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setImportOpen(false)} aria-label="关闭弹窗">
                <X size={17} />
              </button>
            </header>

            <div className="import-split">
              <div className="import-pane input-pane">
                <div className="import-pane-tools">
                  <span>粘贴或导入剧本</span>
                  <div className="import-pane-actions">
                    <button type="button" className="mini-btn" onClick={() => fileInputRef.current?.click()}>
                      读取 .txt / .md
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      hidden
                      accept=".txt,.md,text/plain,text/markdown"
                      onChange={(e) => { handleImportFile(e.target.files?.[0]); e.target.value = ""; }}
                    />
                    <button type="button" className="mini-btn accent" onClick={() => { setImportRaw(SAMPLE_STRUCTURED_SCRIPT); setVoiceOverrides({}); setDirectionOverrides({}); }}>
                      填入示例
                    </button>
                    <button type="button" className="mini-btn" onClick={() => void copyAiPrompt()} title="复制格式要求发给任意 AI，直接生成可导入剧本">
                      {copiedPrompt ? <Check size={12} /> : <Copy size={12} />}
                      {copiedPrompt ? "已复制提示词" : "复制 AI 提示词"}
                    </button>
                    <button type="button" className="mini-btn" onClick={() => setImportRaw("")}>清空</button>
                  </div>
                </div>
                <textarea
                  className="import-textarea"
                  value={importRaw}
                  onChange={(e) => setImportRaw(e.target.value)}
                  placeholder={SAMPLE_STRUCTURED_SCRIPT}
                  spellCheck={false}
                />
              </div>

              <div className="import-pane preview-pane">
                {!parsedPreview.segments.length && !parsedPreview.roles.length ? (
                  <div className="import-empty">在左侧输入或粘贴长剧本，这里会实时解析角色配音映射与分段台词。</div>
                ) : (
                  <>
                    <div className="import-preview-section">
                      <div className="import-section-title">
                        <strong>1. 角色音色与导演映射（{parsedPreview.roles.length}）</strong>
                        <small>导入前可直接微调</small>
                      </div>
                      <div className="import-role-list">
                        {parsedPreview.roles.map((r) => (
                          <div key={r.role} className="import-role-card">
                            <div className="import-role-top">
                              <span className="cast-role-badge">{r.role}</span>
                              <select
                                value={r.voiceAssetId}
                                onChange={(e) => setVoiceOverrides((prev) => ({ ...prev, [r.role]: e.target.value }))}
                              >
                                {voices.map((v) => (
                                  <option key={v.id} value={v.id}>{v.name}</option>
                                ))}
                              </select>
                              {r.autoMatched ? (
                                <em className="match-tag ok">已匹配「{r.rawVoice}」</em>
                              ) : r.rawVoice ? (
                                <em className="match-tag warn">未找到「{r.rawVoice}」</em>
                              ) : (
                                <em className="match-tag">默认音色</em>
                              )}
                            </div>
                            <input
                              className="cast-direction-input"
                              value={r.direction}
                              onChange={(e) => setDirectionOverrides((prev) => ({ ...prev, [r.role]: e.target.value }))}
                              placeholder="编辑该角色导演提示词（可选）…"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="import-preview-section">
                      <div className="import-section-title">
                        <strong>2. 分段台词预览（{parsedPreview.segments.length} 段）</strong>
                        {parsedPreview.pauseMs !== undefined && <small>默认停顿 {parsedPreview.pauseMs}ms</small>}
                      </div>
                      <div className="import-seg-list">
                        {parsedPreview.segments.map((seg, i) => {
                          const vName = voices.find((v) => v.id === seg.voiceAssetId)?.name || "未选音色";
                          return (
                            <div key={i} className="import-seg-card">
                              <div className="import-seg-meta">
                                <b>#{i + 1}</b>
                                <strong>{seg.role}</strong>
                                <span>{vName}</span>
                                {seg.direction && <em>· {seg.direction}</em>}
                              </div>
                              <p>{seg.text}</p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            <footer className="modal-foot">
              <span className="import-stats">
                实时解析：{parsedPreview.roles.length} 个角色 · {parsedPreview.segments.length} 段台词 · 共 {totalPreviewChars.toLocaleString()} 字
              </span>
              <div className="segments-bar-group">
                <button type="button" className="button ghost compact-btn" disabled={!parsedPreview.segments.length} onClick={() => commitImport(false)}>
                  追加到现有脚本
                </button>
                <button type="button" className="button primary compact-btn" disabled={!parsedPreview.segments.length} onClick={() => commitImport(true)}>
                  覆盖导入为多段脚本
                </button>
              </div>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
