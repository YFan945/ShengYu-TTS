"use client";

import { ArrowDown, ArrowUp, Combine, LoaderCircle, Plus, RotateCcw, Scissors, Sparkles, Trash2 } from "lucide-react";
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
  onMergeAll: () => Promise<void>;
}) {
  const readyCount = segments.filter((seg) => Boolean(seg.generationId && seg.audioUrl)).length;
  const pendingCount = segments.filter((seg) => seg.text.trim() && !(seg.generationId && seg.audioUrl)).length;
  const busy = Boolean(generatingId) || batchRunning || merging;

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
          <label className="pause-select">
            <span>段间停顿</span>
            <select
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
          <button type="button" className="button primary" disabled={busy || readyCount < 2} onClick={() => void onMergeAll()}>
            {merging ? <LoaderCircle className="spin" size={15} /> : <Combine size={15} />}
            {merging ? "正在拼接…" : `一键拼接（${readyCount}/${segments.length}）`}
          </button>
        </div>
      </div>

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
                  <span className="segment-index">#{index + 1}</span>
                  <select
                    aria-label={`第 ${index + 1} 段音色`}
                    value={seg.voiceAssetId}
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
                  onChange={(e) => updateSegment(seg.id, { direction: e.target.value }, true)}
                  placeholder="本段导演指令（可选，留空则自然演绎）"
                />
                <textarea
                  className="segment-text"
                  value={seg.text}
                  onChange={(e) => updateSegment(seg.id, { text: e.target.value }, true)}
                  placeholder={`输入第 ${index + 1} 段台词或播报文本`}
                />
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
