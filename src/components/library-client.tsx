"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BadgeCheck, Heart, Library, Pencil, Save, Search, Trash2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { LoadingState } from "@/components/loading-state";
import { VoicePreviewButton } from "@/components/voice-preview-button";
import { SampleAudioButton } from "@/components/sample-audio-button";
import type { VoiceAssetDto } from "@/lib/types";

const filters = [
  { id: "all", label: "全部" },
  { id: "official", label: "官方精选" },
  { id: "builtin", label: "内置设计" },
  { id: "design", label: "我的设计" },
  { id: "clone", label: "克隆音色" },
  { id: "favorite", label: "收藏" },
];

function voiceTypeLabel(item: VoiceAssetDto) {
  return item.origin === "official" ? "官方预置" : item.origin === "builtin" ? "内置设计" : item.kind === "clone" ? "授权克隆" : "我的设计";
}

export function LibraryClient() {
  const [items, setItems] = useState<VoiceAssetDto[]>([]);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<VoiceAssetDto | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [removing, setRemoving] = useState<VoiceAssetDto | null>(null);
  const [removeNeedsForce, setRemoveNeedsForce] = useState(false);
  const editNameInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/voices", { cache: "no-store" });
      if (response.ok) setItems(await response.json());
      else setMessage("音色库加载失败，请稍后重试");
    } catch { setMessage("音色库加载失败，请稍后重试"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!editing) return;
    editNameInput.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setEditing(null); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editing]);

  async function confirmRemove() {
    const item = removing;
    setRemoving(null); setRemoveNeedsForce(false);
    if (!item) return;
    const response = await fetch(`/api/voices/${item.id}${removeNeedsForce ? "?force=true" : ""}`, { method: "DELETE" });
    if (response.status === 409) {
      // 音色仍有关联作品：重新弹出对话框，说明强制删除的后果。
      setRemoving(item); setRemoveNeedsForce(true);
      return;
    }
    const body = await response.json().catch(() => ({}));
    setMessage(response.ok ? "音色已删除" : body.error || "删除失败");
    await load();
  }

  async function favorite(item: VoiceAssetDto) {
    try {
      const response = await fetch(`/api/voices/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ favorite: !item.favorite }),
      });
      if (!response.ok) setMessage("收藏状态更新失败，请稍后重试");
      await load();
    } catch {
      setMessage("网络异常，收藏状态更新失败");
    }
  }

  function beginEdit(item: VoiceAssetDto) {
    setEditing(item); setEditName(item.name); setEditDescription(item.description);
  }

  async function saveEdit() {
    if (!editing || !editName.trim()) return;
    const response = await fetch(`/api/voices/${editing.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: editName, description: editDescription }),
    });
    const body = await response.json().catch(() => ({}));
    setMessage(response.ok ? "音色名称和备注已更新" : body.error || "修改失败");
    if (response.ok) setEditing(null);
    await load();
  }

  const visible = items.filter((item) => {
    const byKind = filter === "all" || filter === item.origin || (filter === "design" && item.kind === "design" && item.origin === "user") || (filter === "clone" && item.kind === "clone") || (filter === "favorite" && item.favorite);
    return byKind && (!query || `${item.name}${item.description}${item.tags.join("")}`.toLowerCase().includes(query.toLowerCase()));
  });

  return (
    <div className="collection-page">
      <header className="collection-header">
        <div><span className="eyebrow">音色库</span><h1>集中管理所有可用音色</h1><p>浏览官方预置、设计配方和授权克隆，并直接用于音频合成。</p></div>
        <Library size={34} />
      </header>
      <div className="library-toolbar">
        <div className="segmented library-segments">
          {filters.map((item) => <button key={item.id} className={filter === item.id ? "active" : ""} onClick={() => setFilter(item.id)}>{item.label}</button>)}
        </div>
        <label className="search-box"><Search size={16} /><input aria-label="搜索音色" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索音色" /></label>
      </div>
      {message && <p className="status-message">{message}</p>}
      {loading ? <LoadingState rows={5} label="正在加载音色库" /> : (
        <div className="voice-library-grid">
          {visible.map((item) => (
            <article key={item.id} className={`library-card voice-asset-card tone-${item.kind === "clone" ? "clone" : item.origin}`}>
              <button className={item.favorite ? "favorite-button active" : "favorite-button"} onClick={() => favorite(item)} aria-label="收藏"><Heart size={16} fill={item.favorite ? "currentColor" : "none"} /></button>
              <div className="library-orb">{item.name.slice(0, 1)}</div>
              <span className="asset-kind">{voiceTypeLabel(item)}</span>
              <h2>{item.name}</h2>
              <p>{item.description}</p>
              <div className="record-tags">{item.tags.slice(0, 3).map((tag) => <em key={tag}>{tag}</em>)}</div>
              <div className="asset-meta">{item.kind === "clone" && <span><BadgeCheck size={14} />授权已确认</span>}<time>{item.language === "en" ? "English" : "中文"}</time></div>
              <div className="library-actions"><VoicePreviewButton voiceId={item.id} initialUrl={item.previewAudioUrl} compact />{item.kind === "clone" && item.sampleAudioUrl && <SampleAudioButton url={item.sampleAudioUrl} compact />}<Link href={`/?panel=synthesis&voiceId=${encodeURIComponent(item.id)}`}>用于创作</Link>{!item.protected && <button onClick={() => beginEdit(item)} aria-label={`修改 ${item.name}`} title="修改名称和备注"><Pencil size={16} /></button>}{!item.protected && <button onClick={() => { setRemoveNeedsForce(false); setRemoving(item); }} aria-label={`删除 ${item.name}`}><Trash2 size={16} /></button>}</div>
            </article>
          ))}
        </div>
      )}
      {!loading && !visible.length && <div className="page-empty"><Library size={28} /><strong>没有找到匹配的音色</strong><span>调整分类或搜索词，也可以去创作台设计新声音。</span><Link className="button primary" href="/?panel=design">去设计音色</Link></div>}
      {editing && <div className="detail-backdrop" onMouseDown={() => setEditing(null)}><aside className="voice-edit-dialog" role="dialog" aria-modal="true" aria-label="修改音色信息" onMouseDown={(event) => event.stopPropagation()}><button className="drawer-close" onClick={() => setEditing(null)} aria-label="关闭编辑"><X /></button><span className="eyebrow">音色库管理</span><h2>修改名称与备注</h2><label>音色名称<input ref={editNameInput} value={editName} maxLength={80} onChange={(event) => setEditName(event.target.value)} /></label><label>使用备注<textarea value={editDescription} maxLength={800} onChange={(event) => setEditDescription(event.target.value)} placeholder="记录适合的场景、情绪或用途" /></label><button className="button primary" disabled={!editName.trim()} onClick={saveEdit}><Save size={16} />保存修改</button></aside></div>}
      <ConfirmDialog open={removing !== null} danger title={`删除音色“${removing?.name || ""}”及其本地样本？`} description={removeNeedsForce ? "该音色仍有关联作品。强制删除后历史记录会保留，但本地样本文件将被移除，此操作不可撤销。" : "删除后不可恢复，历史记录中的音色快照会保留。"} confirmText={removeNeedsForce ? "强制删除" : "删除"} onConfirm={confirmRemove} onCancel={() => { setRemoving(null); setRemoveNeedsForce(false); }} />
    </div>
  );
}
