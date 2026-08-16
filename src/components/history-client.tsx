"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownToLine, Clock3, Info, RotateCcw, Search, Trash2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { WaveRibbon } from "@/components/wave-ribbon";
import type { GenerationDto } from "@/lib/types";

const PAGE_SIZE = 50;

function modeLabel(item: GenerationDto) { return item.mode === "preset" ? "官方预置" : item.mode === "design" ? "设计音色" : "克隆音色"; }

function usageRows(usage: Record<string, unknown> | null) {
  if (!usage) return [];
  const labels: Record<string, string> = { prompt_tokens: "输入 Token", completion_tokens: "输出 Token", total_tokens: "总 Token" };
  return Object.entries(usage).map(([key, value]) => ({ label: labels[key] || key, value: typeof value === "number" ? value.toLocaleString("zh-CN") : String(value) }));
}

export function HistoryClient() {
  const [items, setItems] = useState<GenerationDto[]>([]);
  const [total, setTotal] = useState(0);
  const [mode, setMode] = useState(""); const [source, setSource] = useState(""); const [date, setDate] = useState(""); const [status, setStatus] = useState(""); const [query, setQuery] = useState(""); const [trash, setTrash] = useState(false); const [selected, setSelected] = useState<string[]>([]); const [detail, setDetail] = useState<GenerationDto | null>(null); const [message, setMessage] = useState("");
  const [purgeTarget, setPurgeTarget] = useState<string[] | null>(null);

  const load = useCallback(async (offset = 0) => {
    const p = new URLSearchParams(); if (mode) p.set("mode", mode); if (status) p.set("status", status); if (query) p.set("query", query); if (source) p.set("origin", source); if (trash) p.set("trash", "true");
    if (date) { const from = new Date(`${date}T00:00:00`).getTime(); p.set("from", String(from)); p.set("to", String(from + 86400000 - 1)); }
    p.set("limit", String(PAGE_SIZE)); p.set("offset", String(offset));
    try {
      const r = await fetch(`/api/generations?${p}`);
      if (!r.ok) { setMessage("生成历史加载失败，请稍后重试。"); return; }
      const body = await r.json() as { items: GenerationDto[]; total: number };
      setTotal(body.total);
      setItems((current) => offset === 0 ? body.items : [...current, ...body.items]);
      if (offset === 0) setSelected([]);
    } catch { setMessage("生成历史加载失败，请稍后重试。"); }
  }, [date, mode, status, query, source, trash]);
  useEffect(() => { const timer = setTimeout(() => { void load(0); }, 220); return () => clearTimeout(timer); }, [load]);

  useEffect(() => {
    if (!detail) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setDetail(null); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detail]);

  async function act(action: "trash" | "restore" | "purge", ids = selected) {
    if (!ids.length) return;
    if (action === "purge") { setPurgeTarget(ids); return; }
    await fetch("/api/generations/bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, action }) });
    setMessage(action === "trash" ? "已移入回收站，7 天后永久删除" : "记录已恢复"); setDetail(null); await load(0);
  }
  async function confirmPurge() {
    const ids = purgeTarget || []; setPurgeTarget(null);
    if (!ids.length) return;
    await fetch("/api/generations/bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, action: "purge" }) });
    setMessage("记录已永久删除"); setDetail(null); await load(0);
  }

  const allSelected = items.length > 0 && selected.length === items.length;
  const detailUsage = usageRows(detail?.usage || null);
  return <div className="collection-page history-page"><header className="collection-header"><div><span className="eyebrow">生成历史</span><h1>{trash ? "查看已删除的生成记录" : "查看每次生成的完整记录"}</h1><p>{trash ? "删除后保留七天，期间可恢复或永久删除。" : "悬停快速查看，点击详情查看当时的文本、音色与指令。"}</p></div><Clock3 size={34} /></header>
    <div className="history-view-tabs"><button className={!trash ? "active" : ""} onClick={() => setTrash(false)}>生成历史</button><button className={trash ? "active" : ""} onClick={() => setTrash(true)}>回收站</button></div>
    <div className="filter-bar"><label className="search-box"><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索文本或指令" /></label><select aria-label="按模式筛选" value={mode} onChange={(e) => setMode(e.target.value)}><option value="">全部模式</option><option value="preset">官方预置</option><option value="design">设计音色</option><option value="clone">克隆音色</option></select><select aria-label="按来源筛选" value={source} onChange={(e) => setSource(e.target.value)}><option value="">全部来源</option><option value="official">官方</option><option value="builtin">内置</option><option value="user">我的音色</option></select><select aria-label="按状态筛选" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">全部状态</option><option value="completed">已完成</option><option value="failed">失败</option><option value="running">生成中</option></select><input className="date-filter" aria-label="生成日期" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
    <div className="bulk-bar"><label><input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? [] : items.map((i) => i.id))} />全选</label><span>已选 {selected.length} 条 · 共 {total} 条记录</span>{trash ? <><button disabled={!selected.length} onClick={() => act("restore")}><RotateCcw size={14} />恢复</button><button className="danger" disabled={!selected.length} onClick={() => act("purge")}><Trash2 size={14} />永久删除</button></> : <button className="danger" disabled={!selected.length} onClick={() => act("trash")}><Trash2 size={14} />移入回收站</button>}</div>{message && <p className="status-message">{message}</p>}
    <div className="history-table" role="list">{items.map((item) => <article key={item.id} className="history-row history-rich-row" role="listitem"><input className="row-check" type="checkbox" aria-label={`选择 ${item.voiceSnapshot?.name || "该记录"}`} checked={selected.includes(item.id)} onChange={() => setSelected((ids) => ids.includes(item.id) ? ids.filter((id) => id !== item.id) : [...ids, item.id])} /><div className={`history-status ${item.status}`}>{item.status === "completed" ? "完成" : item.status === "failed" ? "失败" : "处理中"}</div><div className="history-wave"><WaveRibbon compact active={item.status === "running"} /></div><button className="history-main" onClick={() => setDetail(item)}><strong>{item.input.text || "自动试听文本"}</strong><span>{item.voiceSnapshot?.name || modeLabel(item)} · {modeLabel(item)}</span>{item.error && <em>{item.error}</em>}<span className="history-hover-card"><b>{item.voiceSnapshot?.name || "未记录音色"}</b><i>{"direction" in item.input ? item.input.direction || "无额外指令" : item.input.description}</i><small>{new Date(item.createdAt).toLocaleString("zh-CN")} · {item.elapsedMs ? `${(item.elapsedMs / 1000).toFixed(1)}s` : "暂无"}</small></span></button><div className="history-meta"><span>{new Date(item.createdAt).toLocaleDateString("zh-CN")}</span><small>{item.durationMs ? `${(item.durationMs / 1000).toFixed(1)} 秒音频` : item.elapsedMs ? `${(item.elapsedMs / 1000).toFixed(1)} 秒生成` : "暂无"}</small></div><div className="row-actions"><button onClick={() => setDetail(item)} aria-label="查看详情"><Info size={17} /></button>{item.audioUrl && <a href={item.audioUrl} download aria-label="下载音频"><ArrowDownToLine size={17} /></a>}<button onClick={() => act(trash ? "purge" : "trash", [item.id])} aria-label="删除"><Trash2 size={17} /></button></div></article>)}</div>
    {items.length < total && <div className="history-load-more"><button className="button ghost" onClick={() => void load(items.length)}>加载更多（还有 {total - items.length} 条）</button></div>}
    {!items.length && <div className="page-empty"><Search size={26} /><strong>{trash ? "回收站是空的" : "没有找到匹配的作品"}</strong><span>{trash ? "删除的生成记录会在这里保留七天。" : "调整筛选条件，或回到创作台生成第一段声音。"}</span><Link className="button primary" href="/">去创作台</Link></div>}
    {detail && <div className="detail-backdrop" onMouseDown={() => setDetail(null)}><aside className="detail-drawer" role="dialog" aria-modal="true" aria-label="生成详情" onMouseDown={(e) => e.stopPropagation()}><button className="drawer-close" onClick={() => setDetail(null)} aria-label="关闭详情"><X /></button><span className="eyebrow">生成详情</span><h2>{detail.voiceSnapshot?.name || modeLabel(detail)}</h2>{detail.audioUrl && <audio controls src={detail.audioUrl} />}<dl><div><dt>精确时间</dt><dd>{new Date(detail.createdAt).toLocaleString("zh-CN", { dateStyle: "long", timeStyle: "medium" })}</dd></div><div><dt>音色来源</dt><dd>{detail.voiceSnapshot?.origin || modeLabel(detail)}</dd></div><div><dt>音频 / 生成时长</dt><dd>{detail.durationMs ? `${(detail.durationMs / 1000).toFixed(2)} 秒` : "暂无"} / {detail.elapsedMs ? `${(detail.elapsedMs / 1000).toFixed(2)} 秒` : "暂无"}</dd></div><div><dt>模型与格式</dt><dd>{detail.model} · {detail.format.toUpperCase()}</dd></div><div className="wide"><dt>导演指令 / 音色描述</dt><dd>{"direction" in detail.input ? detail.input.direction || "无" : detail.input.description}</dd></div><div className="wide"><dt>完整文本稿</dt><dd className="script-copy">{detail.input.text || "由模型生成试听文本"}</dd></div>{detailUsage.length > 0 && <div className="wide"><dt>用量统计</dt><dd className="usage-list">{detailUsage.map((row) => <span key={row.label}>{row.label}：<b>{row.value}</b></span>)}</dd></div>}{detail.error && <div className="wide"><dt>错误信息</dt><dd className="script-copy">{detail.error}</dd></div>}</dl></aside></div>}
    <ConfirmDialog open={purgeTarget !== null} danger title={`永久删除 ${purgeTarget?.length || 0} 条记录及音频？`} description="此操作不可撤销，音频文件将一并删除。" confirmText="永久删除" onConfirm={confirmPurge} onCancel={() => setPurgeTarget(null)} />
  </div>;
}
