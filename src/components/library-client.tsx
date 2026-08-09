"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, Heart, Library, Search, Trash2 } from "lucide-react";
import { LoadingState } from "@/components/loading-state";
import { VoicePreviewButton } from "@/components/voice-preview-button";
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

  const load = useCallback(async () => {
    setLoading(true);
    const response = await fetch("/api/voices");
    if (response.ok) setItems(await response.json());
    else setMessage("音色库加载失败，请稍后重试");
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function remove(item: VoiceAssetDto, force = false) {
    if (item.protected || !confirm(`删除音色“${item.name}”及其本地样本？`)) return;
    const response = await fetch(`/api/voices/${item.id}${force ? "?force=true" : ""}`, { method: "DELETE" });
    if (response.status === 409) return remove(item, true);
    const body = await response.json().catch(() => ({}));
    setMessage(response.ok ? "音色已删除" : body.error || "删除失败");
    await load();
  }

  async function favorite(item: VoiceAssetDto) {
    await fetch(`/api/voices/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ favorite: !item.favorite }),
    });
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
              <div className="library-actions"><VoicePreviewButton voiceId={item.id} initialUrl={item.previewAudioUrl || item.sampleAudioUrl} compact /><Link href={`/?panel=synthesis&voiceId=${encodeURIComponent(item.id)}`}>用于创作</Link>{!item.protected && <button onClick={() => remove(item)} aria-label={`删除 ${item.name}`}><Trash2 size={16} /></button>}</div>
            </article>
          ))}
        </div>
      )}
      {!loading && !visible.length && <div className="page-empty"><Library size={28} /><strong>没有找到匹配的音色</strong><span>调整分类或搜索词，也可以去创作台设计新声音。</span></div>}
    </div>
  );
}
