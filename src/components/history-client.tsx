"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Archive, ArrowDownToLine, Check, Clock3, Copy, Info, LoaderCircle, Play, RotateCcw, Search, Square, Trash2, Waves, X } from "lucide-react";
import { AudioPlayer } from "@/components/audio-player";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { LoadingState } from "@/components/loading-state";
import { WaveRibbon } from "@/components/wave-ribbon";
import { playExclusiveAudio } from "@/lib/browser-audio";
import type { GenerationDto, ProjectDto } from "@/lib/types";

const PAGE_SIZE = 50;

function modeLabel(item: GenerationDto) { return item.mode === "preset" ? "官方预置" : item.mode === "design" ? "设计音色" : "克隆音色"; }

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

export function HistoryClient() {
  const [items, setItems] = useState<GenerationDto[]>([]);
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [projectId, setProjectId] = useState("");
  const [mode, setMode] = useState(""); const [source, setSource] = useState(""); const [date, setDate] = useState(""); const [status, setStatus] = useState("");
  const [query, setQuery] = useState(""); const [debouncedQuery, setDebouncedQuery] = useState("");
  const [trash, setTrash] = useState(false); const [selected, setSelected] = useState<string[]>([]);
  const [detail, setDetail] = useState<GenerationDto | null>(null); const [message, setMessage] = useState("");
  const [purgeTarget, setPurgeTarget] = useState<string[] | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const quickAudio = useRef<HTMLAudioElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);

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
    if (offset === 0) setLoading(true);
    const p = new URLSearchParams();
    if (projectId) p.set("projectId", projectId);
    if (mode) p.set("mode", mode);
    if (status) p.set("status", status);
    if (debouncedQuery) p.set("query", debouncedQuery);
    if (source) p.set("origin", source);
    if (trash) p.set("trash", "true");
    if (date) { const from = new Date(`${date}T00:00:00`).getTime(); p.set("from", String(from)); p.set("to", String(from + 86400000 - 1)); }
    p.set("limit", String(PAGE_SIZE)); p.set("offset", String(offset));
    try {
      const r = await fetch(`/api/generations?${p}`, { cache: "no-store" });
      if (!r.ok) { setMessage("生成历史加载失败，请稍后重试。"); return; }
      const body = await r.json() as { items: GenerationDto[]; total: number };
      setTotal(body.total);
      setItems((current) => offset === 0 ? body.items : [...current, ...body.items]);
      if (offset === 0) setSelected([]);
    } catch { setMessage("生成历史加载失败，请稍后重试。"); }
    finally { if (offset === 0) setLoading(false); }
  }, [date, mode, projectId, status, debouncedQuery, source, trash]);

  useEffect(() => { void load(0); }, [load]);

  useEffect(() => {
    if (!detail) return;
    drawerCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setDetail(null); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detail]);

  async function toggleQuickPlay(item: GenerationDto) {
    const player = quickAudio.current;
    if (!player || !item.audioUrl) return;
    if (playingId === item.id) {
      player.pause();
      player.currentTime = 0;
      setPlayingId(null);
      return;
    }
    try {
      player.src = item.audioUrl;
      setPlayingId(item.id);
      await playExclusiveAudio(player);
    } catch {
      setPlayingId(null);
      setMessage("音频播放失败，文件可能已被移除。");
    }
  }

  async function copyScript(item: GenerationDto) {
    if (!item.input.text) return;
    try {
      await navigator.clipboard.writeText(item.input.text);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((current) => current === item.id ? null : current), 1800);
    } catch {
      setMessage("复制失败，请手动选中文本复制。");
    }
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

  async function act(action: "trash" | "restore" | "purge", ids = selected) {
    if (!ids.length) return;
    if (action === "purge") { setPurgeTarget(ids); return; }
    try {
      const response = await fetch("/api/generations/bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, action }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage(body.error || "操作失败，请稍后重试。"); return; }
      const count = Number(body.count) || 0;
      const skipped = ids.length - count;
      const result = action === "trash" ? "已移入回收站 " + count + " 条" : "已恢复 " + count + " 条";
      setMessage(result + (skipped > 0 ? "，跳过 " + skipped + " 条状态已变化或仍在处理的记录" : ""));
      setDetail(null);
      await load(0);
    } catch { setMessage("网络异常，操作未完成。"); }
  }
  async function confirmPurge() {
    const ids = purgeTarget || []; setPurgeTarget(null);
    if (!ids.length) return;
    try {
      const response = await fetch("/api/generations/bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, action: "purge" }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage(body.error || "永久删除失败，请稍后重试。"); return; }
      const count = Number(body.count) || 0;
      const failures = Number(body.failures) || 0;
      setMessage("已永久删除 " + count + " 条" + (failures ? "，" + failures + " 条音频未能删除，可重试" : ""));
      setDetail(null);
      await load(0);
    } catch { setMessage("网络异常，永久删除失败。"); }
  }

  const allSelected = items.length > 0 && selected.length === items.length;
  const detailUsage = usageRows(detail?.usage || null);
  return <div className="collection-page history-page"><header className="collection-header"><div><span className="eyebrow">生成历史</span><h1>{trash ? "查看已删除的生成记录" : "查看每次生成的完整记录"}</h1><p>{trash ? "删除后保留七天，期间可恢复或永久删除。" : "支持按项目、模式、来源和日期筛选，行内一键试听或批量打包导出 ZIP。"}</p></div><Clock3 size={34} /></header>
    <audio ref={quickAudio} preload="none" onPause={() => setPlayingId(null)} onEnded={() => setPlayingId(null)} />
    <div className="history-view-tabs"><button className={!trash ? "active" : ""} onClick={() => setTrash(false)}>生成历史</button><button className={trash ? "active" : ""} onClick={() => setTrash(true)}>回收站</button></div>
    <div className="filter-bar history-filter-grid"><label className="search-box"><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索文本或指令" /></label><select aria-label="按项目筛选" value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">全部项目</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select><select aria-label="按模式筛选" value={mode} onChange={(e) => setMode(e.target.value)}><option value="">全部模式</option><option value="preset">官方预置</option><option value="design">设计音色</option><option value="clone">克隆音色</option></select><select aria-label="按来源筛选" value={source} onChange={(e) => setSource(e.target.value)}><option value="">全部来源</option><option value="official">官方</option><option value="builtin">内置</option><option value="user">我的音色</option></select><select aria-label="按状态筛选" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">全部状态</option><option value="completed">已完成</option><option value="failed">失败</option><option value="running">生成中</option></select><input className="date-filter" aria-label="生成日期" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
    <div className="bulk-bar"><label><input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? [] : items.map((i) => i.id))} />全选</label><span>已选 {selected.length} 条 · 共 {total} 条记录</span>{!trash && <button disabled={!selected.length || exporting} onClick={() => void bulkExportZip()}>{exporting ? <LoaderCircle className="spin" size={14} /> : <Archive size={14} />}批量下载 ZIP</button>}{trash ? <><button disabled={!selected.length} onClick={() => act("restore")}><RotateCcw size={14} />恢复</button><button className="danger" disabled={!selected.length} onClick={() => act("purge")}><Trash2 size={14} />永久删除</button></> : <button className="danger" disabled={!selected.length} onClick={() => act("trash")}><Trash2 size={14} />移入回收站</button>}</div>{message && <p className="status-message" role="status" aria-live="polite">{message}</p>}
    {loading ? <LoadingState compact rows={5} label="正在加载生成历史" /> : (
      <div className="history-table" role="list">{items.map((item) => {
        const isPlaying = playingId === item.id;
        return <article key={item.id} className="history-row history-rich-row" role="listitem"><input className="row-check" type="checkbox" aria-label={`选择 ${item.voiceSnapshot?.name || "该记录"}`} checked={selected.includes(item.id)} onChange={() => setSelected((ids) => ids.includes(item.id) ? ids.filter((id) => id !== item.id) : [...ids, item.id])} /><div className={`history-status ${item.status}`}>{item.status === "completed" ? "完成" : item.status === "failed" ? "失败" : "处理中"}</div><div className="history-wave"><WaveRibbon compact active={item.status === "running" || isPlaying} /></div><button className="history-main" onClick={() => setDetail(item)}><strong>{item.input.text || "自动试听文本"}</strong><span>{item.voiceSnapshot?.name || modeLabel(item)} · {modeLabel(item)}</span>{item.error && <em>{item.error}</em>}<span className="history-hover-card"><b>{item.voiceSnapshot?.name || "未记录音色"}</b><i>{"direction" in item.input ? item.input.direction || "无额外指令" : item.input.description}</i><small>{new Date(item.createdAt).toLocaleString("zh-CN")} · {item.elapsedMs ? `${(item.elapsedMs / 1000).toFixed(1)}s` : "暂无"}</small></span></button><div className="history-meta"><span>{new Date(item.createdAt).toLocaleDateString("zh-CN")}</span><small>{item.durationMs ? `${(item.durationMs / 1000).toFixed(1)} 秒音频` : item.elapsedMs ? `${(item.elapsedMs / 1000).toFixed(1)} 秒生成` : "暂无"}</small></div><div className="row-actions">{item.status === "completed" && item.audioUrl && <button className={isPlaying ? "playing" : ""} onClick={() => void toggleQuickPlay(item)} aria-label={isPlaying ? "停止播放" : "快速播放"} title={isPlaying ? "停止播放" : "快速播放"}>{isPlaying ? <Square size={14} fill="currentColor" /> : <Play size={15} fill="currentColor" />}</button>}<button onClick={() => setDetail(item)} aria-label="查看详情" title="查看详情"><Info size={17} /></button>{item.audioUrl && <a href={`${item.audioUrl}?download=1`} download aria-label="下载音频" title="下载音频"><ArrowDownToLine size={17} /></a>}<button onClick={() => act(trash ? "purge" : "trash", [item.id])} aria-label="删除" title={trash ? "永久删除" : "移入回收站"}><Trash2 size={17} /></button></div></article>;
      })}</div>
    )}
    {!loading && items.length < total && <div className="history-load-more"><button className="button ghost" onClick={() => void load(items.length)}>加载更多（还有 {total - items.length} 条）</button></div>}
    {!loading && !items.length && <div className="page-empty"><Search size={26} /><strong>{trash ? "回收站是空的" : "没有找到匹配的作品"}</strong><span>{trash ? "删除的生成记录会在这里保留七天。" : "调整筛选条件，或回到创作台生成第一段声音。"}</span><Link className="button primary" href="/">去创作台</Link></div>}
    {detail && <div className="detail-backdrop" onMouseDown={() => setDetail(null)}><aside className="detail-drawer" role="dialog" aria-modal="true" aria-label="生成详情" onMouseDown={(e) => e.stopPropagation()}><button ref={drawerCloseRef} className="drawer-close" onClick={() => setDetail(null)} aria-label="关闭详情"><X /></button><span className="eyebrow">生成详情</span><h2>{detail.voiceSnapshot?.name || modeLabel(detail)}</h2>{detail.audioUrl && <AudioPlayer src={detail.audioUrl} label="历史作品播放器" />}<div className="drawer-quick-actions">{detail.input.text && <button type="button" className="button ghost" onClick={() => void copyScript(detail)}>{copiedId === detail.id ? <Check size={15} /> : <Copy size={15} />}{copiedId === detail.id ? "已复制文本" : "复制文本"}</button>}{detail.voiceSnapshot?.id && detail.voiceSnapshot.id !== "merged" && <Link className="button secondary" href={`/?panel=synthesis&voiceId=${encodeURIComponent(detail.voiceSnapshot.id)}`}><Waves size={15} />用此音色创作</Link>}{detail.audioUrl && <a className="button ghost" href={`${detail.audioUrl}?download=1`} download><ArrowDownToLine size={15} />下载音频</a>}</div><dl><div><dt>精确时间</dt><dd>{new Date(detail.createdAt).toLocaleString("zh-CN", { dateStyle: "long", timeStyle: "medium" })}</dd></div><div><dt>音色来源</dt><dd>{originLabel(detail.voiceSnapshot?.origin, modeLabel(detail))}</dd></div><div><dt>音频 / 生成时长</dt><dd>{detail.durationMs ? `${(detail.durationMs / 1000).toFixed(2)} 秒` : "暂无"} / {detail.elapsedMs ? `${(detail.elapsedMs / 1000).toFixed(2)} 秒` : "暂无"}</dd></div><div><dt>模型与格式</dt><dd>{detail.model} · {detail.format.toUpperCase()}</dd></div><div className="wide"><dt>导演指令 / 音色描述</dt><dd>{"direction" in detail.input ? detail.input.direction || "无" : detail.input.description}</dd></div><div className="wide"><dt>完整文本稿</dt><dd className="script-copy">{detail.input.text || "由模型生成试听文本"}</dd></div>{detailUsage.length > 0 && <div className="wide"><dt>用量统计</dt><dd className="usage-list">{detailUsage.map((row) => <span key={row.label}>{row.label}：<b>{row.value}</b></span>)}</dd></div>}{detail.error && <div className="wide"><dt>错误信息</dt><dd className="script-copy">{detail.error}</dd></div>}</dl></aside></div>}
    <ConfirmDialog open={purgeTarget !== null} danger title={`永久删除 ${purgeTarget?.length || 0} 条记录及音频？`} description="此操作不可撤销，音频文件将一并删除。" confirmText="永久删除" onConfirm={confirmPurge} onCancel={() => setPurgeTarget(null)} />
  </div>;
}
