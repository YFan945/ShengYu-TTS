"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Archive, ArrowDownToLine, Calendar, Info, LoaderCircle, Pause, Play, RotateCcw, Search, Trash2, X } from "lucide-react";
import { useAudioDock } from "@/components/audio-dock-provider";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { GenerationDetailDrawer } from "@/components/generation-detail-drawer";
import { LoadingState } from "@/components/loading-state";
import type { GenerationDto, ProjectDto } from "@/lib/types";

const PAGE_SIZE = 50;

function modeLabel(item: GenerationDto) {
  return item.mode === "preset" ? "官方预置" : item.mode === "design" ? "设计音色" : "克隆音色";
}

export function HistoryClient() {
  const dock = useAudioDock();
  const [items, setItems] = useState<GenerationDto[]>([]);
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [projectId, setProjectId] = useState("");
  const [mode, setMode] = useState("");
  const [source, setSource] = useState("");
  const [date, setDate] = useState("");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [trash, setTrash] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [detail, setDetail] = useState<GenerationDto | null>(null);
  const [message, setMessage] = useState("");
  const [purgeTarget, setPurgeTarget] = useState<string[] | null>(null);
  const [exporting, setExporting] = useState(false);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const loadSeqRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);

  function formatDateZh(iso: string) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    return m ? `${m[1]}年${Number(m[2])}月${Number(m[3])}日` : iso;
  }

  function openDatePicker() {
    const el = dateInputRef.current;
    if (!el) return;
    if (typeof el.showPicker === "function") {
      try { el.showPicker(); return; } catch { /* fallback to focus */ }
    }
    el.focus();
    el.click();
  }

  useEffect(() => {
    fetch("/api/projects", { cache: "no-store" })
      .then((r) => r.ok ? r.json() as Promise<ProjectDto[]> : [])
      .then(setProjects)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 220);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(async (offset = 0) => {
    const seq = ++loadSeqRef.current;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    if (offset === 0) setLoading(true);
    const p = new URLSearchParams();
    if (projectId) p.set("projectId", projectId);
    if (mode) p.set("mode", mode);
    if (status) p.set("status", status);
    if (debouncedQuery) p.set("query", debouncedQuery);
    if (source) p.set("origin", source);
    if (trash) p.set("trash", "true");
    if (date) {
      const from = new Date(`${date}T00:00:00`).getTime();
      p.set("from", String(from));
      p.set("to", String(from + 86400000 - 1));
    }
    p.set("limit", String(PAGE_SIZE));
    p.set("offset", String(offset));
    try {
      const r = await fetch(`/api/generations?${p}`, { cache: "no-store", signal: controller.signal });
      if (seq !== loadSeqRef.current) return;
      if (!r.ok) { setMessage("生成历史加载失败，请稍后重试。"); return; }
      const body = await r.json() as { items: GenerationDto[]; total: number };
      if (seq !== loadSeqRef.current) return;
      setTotal(body.total);
      setItems((current) => {
        if (offset === 0) return body.items;
        const seen = new Set(current.map((item) => item.id));
        const fresh = body.items.filter((item) => !seen.has(item.id));
        return [...current, ...fresh];
      });
      if (offset === 0) setSelected([]);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (seq === loadSeqRef.current) setMessage("生成历史加载失败，请稍后重试。");
    } finally {
      if (offset === 0 && seq === loadSeqRef.current) setLoading(false);
    }
  }, [date, mode, projectId, status, debouncedQuery, source, trash]);

  useEffect(() => {
    void load(0);
    return () => { loadAbortRef.current?.abort(); };
  }, [load]);

  function playInDock(item: GenerationDto) {
    if (!item.audioUrl) return;
    dock.playTrack({
      id: item.id,
      title: item.voiceSnapshot?.name || modeLabel(item),
      subtitle: item.input.text ? item.input.text.slice(0, 42) : "生成历史音频",
      src: item.audioUrl,
      format: item.format,
      downloadUrl: `${item.audioUrl}?download=1`,
    });
  }

  async function bulkExportZip() {
    if (!selected.length || exporting) return;
    setExporting(true);
    setMessage("正在打包所选音频…");
    try {
      const response = await fetch("/api/generations/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selected }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        setMessage(body.error || "批量下载失败");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `shengyu-audio-export-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(`已打包下载所选音频（${selected.length} 条记录）。`);
    } catch {
      setMessage("网络异常，批量下载失败。");
    } finally {
      setExporting(false);
    }
  }

  const actingRef = useRef(false);

  async function act(action: "trash" | "restore" | "purge", ids = selected) {
    if (!ids.length || actingRef.current) return;
    if (action === "purge") { setPurgeTarget(ids); return; }
    actingRef.current = true;
    try {
      const response = await fetch("/api/generations/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, action }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage(body.error || "操作失败，请稍后重试。"); return; }
      const count = Number(body.count) || 0;
      const skipped = ids.length - count;
      const result = action === "trash" ? "已移入回收站 " + count + " 条" : "已恢复 " + count + " 条";
      setMessage(result + (skipped > 0 ? "，跳过 " + skipped + " 条状态已变化或仍在处理的记录" : ""));
      setDetail(null);
      await load(0);
    } catch { setMessage("网络异常，操作未完成。"); }
    finally { actingRef.current = false; }
  }

  async function confirmPurge() {
    const ids = purgeTarget || [];
    setPurgeTarget(null);
    if (!ids.length || actingRef.current) return;
    actingRef.current = true;
    try {
      const response = await fetch("/api/generations/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, action: "purge" }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage(body.error || "永久删除失败，请稍后重试。"); return; }
      const count = Number(body.count) || 0;
      const failures = Number(body.failures) || 0;
      dock.clearTrackIfMatches(ids);
      setMessage("已永久删除 " + count + " 条" + (failures ? "，" + failures + " 条音频未能删除，可重试" : ""));
      setDetail(null);
      await load(0);
    } catch { setMessage("网络异常，永久删除失败。"); }
    finally { actingRef.current = false; }
  }

  const allSelected = items.length > 0 && selected.length === items.length;

  return (
    <div className="page-shell">
      <header className="page-topbar">
        <div className="page-topbar-title">
          <h1>{trash ? "回收站" : "生成历史"}</h1>
          <p>{trash ? "删除后保留七天，期间可恢复或永久删除" : "支持按项目、模式、来源和日期筛选，点击即在底栏试听或查看详情"}</p>
        </div>
        <div className="segmented compact-seg">
          <button type="button" className={!trash ? "active" : ""} onClick={() => setTrash(false)}>全部历史</button>
          <button type="button" className={trash ? "active" : ""} onClick={() => setTrash(true)}>回收站</button>
        </div>
      </header>

      <div className="page-scroll-body">
        <div className="collection-container">
          <div className="filter-bar history-filter-grid">
            <label className="search-box">
              <Search size={15} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索文本或指令…" />
            </label>
            <select aria-label="按项目筛选" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">全部项目</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
            <select aria-label="按模式筛选" value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="">全部模式</option>
              <option value="preset">官方预置</option>
              <option value="design">设计音色</option>
              <option value="clone">克隆音色</option>
            </select>
            <select aria-label="按来源筛选" value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">全部来源</option>
              <option value="official">官方</option>
              <option value="builtin">内置</option>
              <option value="user">我的音色</option>
            </select>
            <select aria-label="按状态筛选" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">全部状态</option>
              <option value="completed">已完成</option>
              <option value="failed">失败</option>
              <option value="running">生成中</option>
            </select>
            <div className={date ? "date-picker-shell has-value" : "date-picker-shell"}>
              <button type="button" className="date-picker-trigger" onClick={openDatePicker} aria-label="按生成日期筛选">
                <Calendar size={14} />
                <span>{date ? formatDateZh(date) : "选择日期"}</span>
              </button>
              {date && (
                <button type="button" className="date-picker-clear" onClick={() => setDate("")} aria-label="清除日期筛选" title="清除日期">
                  <X size={13} />
                </button>
              )}
              <input
                ref={dateInputRef}
                className="date-picker-native"
                aria-label="生成日期"
                type="date"
                tabIndex={-1}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>

          <div className="bulk-bar">
            <label>
              <input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? [] : items.map((i) => i.id))} />
              全选
            </label>
            <span>已选 {selected.length} 条 · 共 {total} 条记录</span>
            {!trash && (
              <button type="button" disabled={!selected.length || exporting} onClick={() => void bulkExportZip()}>
                {exporting ? <LoaderCircle className="spin" size={14} /> : <Archive size={14} />}批量下载 ZIP
              </button>
            )}
            {trash ? (
              <>
                <button type="button" disabled={!selected.length} onClick={() => void act("restore")}><RotateCcw size={14} />恢复</button>
                <button type="button" className="danger" disabled={!selected.length} onClick={() => void act("purge")}><Trash2 size={14} />永久删除</button>
              </>
            ) : (
              <button type="button" className="danger" disabled={!selected.length} onClick={() => void act("trash")}><Trash2 size={14} />移入回收站</button>
            )}
          </div>

          {message && <p className="status-message" role="status" aria-live="polite">{message}</p>}

          {loading ? (
            <LoadingState compact rows={5} label="正在加载生成历史" />
          ) : (
            <div className="history-list-card" role="list">
              {items.map((item) => {
                const isPlaying = dock.track?.id === item.id && dock.playing;
                const isCurrent = dock.track?.id === item.id;
                return (
                  <article key={item.id} className={isCurrent ? "history-row active" : "history-row"} role="listitem">
                    <input
                      className="row-check"
                      type="checkbox"
                      aria-label={`选择 ${item.voiceSnapshot?.name || "该记录"}`}
                      checked={selected.includes(item.id)}
                      onChange={() => setSelected((ids) => ids.includes(item.id) ? ids.filter((id) => id !== item.id) : [...ids, item.id])}
                    />
                    {item.status === "completed" && item.audioUrl ? (
                      <button
                        type="button"
                        className={isPlaying ? "history-play-btn playing" : "history-play-btn"}
                        onClick={() => playInDock(item)}
                        aria-label={isPlaying ? "暂停播放" : "在底部播放栏试听"}
                        title={isPlaying ? "暂停播放" : "播放"}
                      >
                        {isPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                      </button>
                    ) : (
                      <span className={`history-status ${item.status}`}>
                        {item.status === "failed" ? "失败" : "处理中"}
                      </span>
                    )}

                    <button type="button" className="history-main" onClick={() => setDetail(item)}>
                      <div className="history-title-line">
                        <strong>{item.input.text || "自动试听文本"}</strong>
                        <span className="history-voice-chip">{item.voiceSnapshot?.name || modeLabel(item)}</span>
                      </div>
                      <span className="history-sub">
                        {modeLabel(item)} · {item.format.toUpperCase()}
                        {"direction" in item.input && item.input.direction ? ` · ${item.input.direction}` : ""}
                      </span>
                      {item.error && <em>{item.error}</em>}
                    </button>

                    <div className="history-meta">
                      <span>{new Date(item.createdAt).toLocaleDateString("zh-CN")}</span>
                      <small>{item.durationMs ? `${(item.durationMs / 1000).toFixed(1)}s` : item.elapsedMs ? `${(item.elapsedMs / 1000).toFixed(1)}s` : "—"}</small>
                    </div>

                    <div className="row-actions">
                      <button type="button" onClick={() => setDetail(item)} aria-label="查看详情" title="查看详情"><Info size={15} /></button>
                      {item.audioUrl && (
                        <a href={`${item.audioUrl}?download=1`} download aria-label="下载音频" title="下载音频"><ArrowDownToLine size={15} /></a>
                      )}
                      <button type="button" onClick={() => void act(trash ? "purge" : "trash", [item.id])} aria-label="删除" title={trash ? "永久删除" : "移入回收站"}>
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {!loading && items.length < total && (
            <div className="history-load-more">
              <button type="button" className="button ghost compact-btn" onClick={() => void load(items.length)}>
                加载更多（还有 {total - items.length} 条）
              </button>
            </div>
          )}

          {!loading && !items.length && (
            <div className="page-empty">
              <Search size={26} />
              <strong>{trash ? "回收站是空的" : "没有找到匹配的作品"}</strong>
              <span>{trash ? "删除的生成记录会在这里保留七天。" : "调整筛选条件，或回到创作台生成第一段声音。"}</span>
              <Link className="button primary compact-btn" href="/">去创作台</Link>
            </div>
          )}
        </div>
      </div>

      <GenerationDetailDrawer detail={detail} onClose={() => setDetail(null)} onCopyError={setMessage} />

      <ConfirmDialog
        open={purgeTarget !== null}
        danger
        title={`永久删除 ${purgeTarget?.length || 0} 条记录及音频？`}
        description="此操作不可撤销，音频文件将一并删除。"
        confirmText="永久删除"
        onConfirm={() => void confirmPurge()}
        onCancel={() => setPurgeTarget(null)}
      />
    </div>
  );
}
