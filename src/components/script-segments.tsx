"use client";

import { ArrowDown, ArrowUp, Combine, LoaderCircle, Plus, RotateCcw, Scissors, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { applyRoleTemplate, parseDialogue } from "@/lib/script-dialogue";
import { AudioPlayer } from "@/components/audio-player";
import type { ScriptSegment, VoiceAssetDto } from "@/lib/types";

export function ScriptSegmentsEditor({
  segments,
  onChange,
  voices,
  defaultVoiceId,
  defaultDirection,
  sourceScript,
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
  const [importOpen, setImportOpen] = useState(false);
  const [dialogue, setDialogue] = useState("");
  const missing = segments.flatMap((segment, index) => segment.generationId && segment.audioUrl ? [] : [index + 1]);
  const readyCount = segments.length - missing.length;
  const pendingCount = segments.filter((seg) => seg.text.trim() && !(seg.generationId && seg.audioUrl)).length;
  const failureCount = segments.filter((seg) => seg.text.trim() && failures[seg.id]).length;
  const busy = Boolean(generatingId) || batchRunning || merging || locked;
  const exportDisabled = busy || missing.length > 0 || readyCount < 2 || readyCount > 100;
  const roles = [...new Set(segments.flatMap((segment) => segment.role ? [segment.role] : []))];

  function importDialogue() {
    const templates = new Map(segments.filter((segment) => segment.role).map((segment) => [segment.role, segment]));
    const added = parseDialogue(dialogue).map((part) => {
      const template = templates.get(part.role);
      return {
        ...part, id: crypto.randomUUID(), pauseMs: defaultPauseMs,
        voiceAssetId: template?.voiceAssetId || defaultVoiceId || voices[0]?.id || "",
        direction: template?.direction ?? defaultDirection,
      };
    });
    if (!added.length) return;
    onChange([...segments, ...added]);
    setDialogue("");
    setImportOpen(false);
  }

  function addSegment() {
    const next: ScriptSegment = {
      id: crypto.randomUUID(),
      voiceAssetId: defaultVoiceId || voices[0]?.id || "",
      direction: defaultDirection,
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

  return (
    <div className="segments-editor">
      <div className="segments-toolbar">
        <div className="segments-toolbar-left">
          <button type="button" className="button ghost" onClick={splitFromScript} disabled={busy || !sourceScript.trim()} title="将单段播报文本按空行拆分为多段">
            <Scissors size={15} />从文本按空行拆分
          </button>
          <button type="button" className="button ghost" onClick={addSegment} disabled={busy}>
            <Plus size={15} />添加段落
          </button>
          <button type="button" className="button ghost" disabled={busy} onClick={() => setImportOpen(!importOpen)}>导入对白</button>
          <label className="pause-select">
            <span>段间停顿</span>
            <select
              disabled={busy}
              aria-label="默认段间停顿时长"
              value={defaultPauseMs}
              onChange={(e) => {
                const ms = Number(e.target.value);
                onDefaultPauseChange(ms);
                onChange(segments.map((seg) => ({ ...seg, pauseMs: ms })));
              }}
            >
              <option value={0}>无停顿</option>
              <option value={200}>200 ms</option>
              <option value={300}>300 ms</option>
              <option value={500}>500 ms</option>
              <option value={800}>800 ms</option>
              <option value={1200}>1200 ms</option>
            </select>
          </label>
        </div>
        <div className="segments-toolbar-right">
          <button type="button" className="button secondary" disabled={busy || pendingCount === 0} onClick={() => void onGenerateAll()}>
            {batchRunning ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />}
            {batchRunning ? "正在批量生成…" : `生成未完成（${pendingCount}）`}
          </button>
          {batchRunning && <button type="button" className="button ghost" onClick={onStopBatch}>停止剩余任务</button>}
          {failureCount > 0 && <button type="button" className="button ghost" disabled={busy} onClick={() => void onRetryFailed()}>重试失败段（{failureCount}）</button>}
          <button type="button" className="button primary" disabled={exportDisabled} onClick={() => void onMergeAll("wav")}>
            {merging ? <LoaderCircle className="spin" size={15} /> : <Combine size={15} />}拼接 WAV
          </button>
          <button type="button" className="button secondary" disabled={exportDisabled} onClick={() => void onMergeAll("mp3")}>拼接 MP3</button>
          <button type="button" className="button secondary" disabled={exportDisabled} onClick={() => void onMergeAll("srt")}>下载 SRT</button>
        </div>
      </div>
      {batchProgress && <p role="status">{batchProgress}</p>}
      {missing.length > 0 && <p role="status">导出前请完成第 {missing.join("、")} 段。空段可删除。</p>}
      {segments.length > 100 && <p role="status">一次最多导出 100 段。</p>}
      {importOpen && <div className="segment-card">
        <textarea className="segment-text" aria-label="粘贴对白" placeholder={"旁白：雨停了。\n角色甲：我们走吧。"} value={dialogue} disabled={busy} onChange={(event) => setDialogue(event.target.value)} />
        <button type="button" className="button secondary" disabled={busy || !dialogue.trim()} onClick={importDialogue}>追加到脚本</button>
      </div>}
      {roles.length > 0 && <div className="segments-toolbar">
        {roles.map((role) => {
          const template = segments.find((segment) => segment.role === role)!;
          return <div className="segments-toolbar-left" key={role}>
            <strong>{role}</strong>
            <select className="segment-direction" aria-label={role + "的音色"} disabled={busy} value={voices.some((voice) => voice.id === template.voiceAssetId) ? template.voiceAssetId : ""} onChange={(event) => onChange(applyRoleTemplate(segments, role, event.target.value, template.direction))}>
              <option value="" disabled>请选择音色</option>
              {voices.map((voice) => <option key={voice.id} value={voice.id}>{voice.name}</option>)}
            </select>
            <input className="segment-direction" aria-label={role + "的导演指令"} placeholder="角色导演指令" maxLength={4000} disabled={busy} value={template.direction} onChange={(event) => onChange(applyRoleTemplate(segments, role, template.voiceAssetId, event.target.value))} />
          </div>;
        })}
      </div>}

      {!segments.length ? (
        <div className="segments-empty">
          <strong>还没有分段脚本</strong>
          <span>点击“从文本按空行拆分”或“添加段落”，即可为不同角色分配不同音色与导演指令，最后一键拼接成完整音频。</span>
        </div>
      ) : (
        <div className="segment-list">
          {segments.map((seg, index) => {
            const isGenerating = generatingId === seg.id;
            const isReady = Boolean(seg.generationId && seg.audioUrl);
            return (
              <article key={seg.id} className={isReady ? "segment-card ready" : "segment-card"}>
                <div className="segment-head">
                  <span className="segment-index">#{index + 1}{seg.role ? " · " + seg.role : ""}</span>
                  <select
                    aria-label={`第 ${index + 1} 段音色`}
                    disabled={busy}
                    value={voices.some((voice) => voice.id === seg.voiceAssetId) ? seg.voiceAssetId : ""}
                    onChange={(e) => updateSegment(seg.id, { voiceAssetId: e.target.value }, true)}
                  >
                    {voices.map((voice) => (
                      <option key={voice.id} value={voice.id}>
                        {voice.name} · {voice.kind === "preset" ? "预置" : voice.kind === "clone" ? "克隆" : "设计"}
                      </option>
                    ))}
                  </select>
                  <label className="segment-pause-input" title="本段结束后的静默停顿（毫秒）">
                    <span>停顿</span>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      step={50}
                      value={seg.pauseMs}
                      onChange={(e) => updateSegment(seg.id, { pauseMs: Math.max(0, Math.min(5000, Number(e.target.value) || 0)) })}
                    />
                    <small>ms</small>
                  </label>
                  <div className="segment-order-btns">
                    <button type="button" disabled={busy || index === 0} onClick={() => moveSegment(index, -1)} aria-label="上移段落" title="上移"><ArrowUp size={14} /></button>
                    <button type="button" disabled={busy || index === segments.length - 1} onClick={() => moveSegment(index, 1)} aria-label="下移段落" title="下移"><ArrowDown size={14} /></button>
                    <button type="button" disabled={busy} onClick={() => removeSegment(seg.id)} aria-label="删除段落" title="删除"><Trash2 size={14} /></button>
                  </div>
                </div>
                <input
                  className="segment-direction"
                  value={seg.direction}
                  disabled={busy}
                  maxLength={4000}
                  onChange={(e) => updateSegment(seg.id, { direction: e.target.value }, true)}
                  placeholder="本段导演指令（可选，留空则自然演绎）"
                />
                <textarea
                  className="segment-text"
                  value={seg.text}
                  disabled={busy}
                  maxLength={16000}
                  onChange={(e) => updateSegment(seg.id, { text: e.target.value }, true)}
                  placeholder={`输入第 ${index + 1} 段台词或播报文本`}
                />
                {failures[seg.id] && <p className="version-error" role="alert">{failures[seg.id]}</p>}
                <div className="segment-foot">
                  <button
                    type="button"
                    className={isReady ? "button ghost" : "button secondary"}
                    disabled={busy || !seg.voiceAssetId || !seg.text.trim()}
                    onClick={() => void onGenerateSegment(seg)}
                  >
                    {isGenerating ? <LoaderCircle className="spin" size={14} /> : isReady ? <RotateCcw size={14} /> : <Sparkles size={14} />}
                    {isGenerating ? "生成中…" : isReady ? "重新生成" : "生成本段"}
                  </button>
                  {isReady && seg.audioUrl && <AudioPlayer compact src={seg.audioUrl} label={`第 ${index + 1} 段试听`} />}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
