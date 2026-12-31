"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { BadgeCheck, Heart, Library, Pencil, Plus, Save, Search, Trash2, WandSparkles, X } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { LoadingState } from "@/components/loading-state";
import { SampleAudioButton } from "@/components/sample-audio-button";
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

const suggestedVoiceTags = ["温柔", "叙事", "沉稳", "活泼", "治愈", "清甜", "电台", "有声书", "短视频", "科普", "广告", "磁性"];

function voiceTypeLabel(item: VoiceAssetDto) {
  return item.origin === "official" ? "官方预置" : item.origin === "builtin" ? "内置设计" : item.kind === "clone" ? "授权克隆" : "我的设计";
}

function voiceToneClass(item: VoiceAssetDto) {
  return `tone-${item.kind === "clone" ? "clone" : item.origin}`;
}

export function LibraryClient() {
  const [items, setItems] = useState<VoiceAssetDto[]>([]);
  const [filter, setFilter] = useState("all");
  const [selectedTag, setSelectedTag] = useState("");
  const [showAllTags, setShowAllTags] = useState(false);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<VoiceAssetDto | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editTags, setEditTags] = useState<string[]>([]);
  const [editTagInput, setEditTagInput] = useState("");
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
    setRemoving(null);
    setRemoveNeedsForce(false);
    if (!item) return;
    try {
      const response = await fetch(`/api/voices/${item.id}${removeNeedsForce ? "?force=true" : ""}`, { method: "DELETE" });
      if (response.status === 409) {
        setRemoving(item);
        setRemoveNeedsForce(true);
        return;
      }
      const body = await response.json().catch(() => ({}));
      setMessage(response.ok ? "音色已删除" : body.error || "删除失败");
      await load();
    } catch {
      setMessage("网络异常，删除音色失败");
    }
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
    setEditing(item);
    setEditName(item.name);
    setEditDescription(item.description);
    setEditTags(item.tags || []);
    setEditTagInput("");
  }

  function addEditTag(raw: string) {
    const clean = raw.trim().slice(0, 20);
    if (!clean) return;
    setEditTags((prev) => (prev.includes(clean) || prev.length >= 8 ? prev : [...prev, clean]));
    setEditTagInput("");
  }

  function toggleEditTag(tag: string) {
    setEditTags((prev) => (prev.includes(tag) ? prev.filter((item) => item !== tag) : prev.length >= 8 ? prev : [...prev, tag]));
  }

  async function saveEdit() {
    if (!editing || !editName.trim()) return;
    try {
      const response = await fetch(`/api/voices/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName, description: editDescription, tags: editTags }),
      });
      const body = await response.json().catch(() => ({}));
      setMessage(response.ok ? "音色名称、标签和备注已更新" : body.error || "修改失败");
      if (response.ok) setEditing(null);
      await load();
    } catch {
      setMessage("网络异常，音色修改失败");
    }
  }

  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      for (const tag of item.tags || []) {
        const clean = tag.trim();
        if (clean) counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"))
      .map(([tag, count]) => ({ tag, count }));
  }, [items]);

  const visible = items.filter((item) => {
    const byKind = filter === "all" || filter === item.origin || (filter === "design" && item.kind === "design" && item.origin === "user") || (filter === "clone" && item.kind === "clone") || (filter === "favorite" && item.favorite);
    const byTag = !selectedTag || item.tags.includes(selectedTag);
    return byKind && byTag && (!query || `${item.name}${item.description}${item.tags.join("")}`.toLowerCase().includes(query.toLowerCase()));
  });

  return (
    <div className="page-shell">
      <header className="page-topbar">
        <div className="page-topbar-title">
          <h1>音色库</h1>
          <p>浏览官方预置、设计配方与授权克隆，一键试听并用于合成</p>
        </div>
        <Link className="button primary compact-btn" href="/?panel=design">
          <WandSparkles size={14} />设计新音色
        </Link>
      </header>

      <div className="page-scroll-body">
        <div className="collection-container">
          <div className="library-toolbar">
            <div className="segmented library-segments">
              {filters.map((item) => (
                <button key={item.id} className={filter === item.id ? "active" : ""} onClick={() => setFilter(item.id)}>
                  {item.label}
                </button>
              ))}
            </div>
            <label className="search-box">
              <Search size={15} />
              <input aria-label="搜索音色" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索音色名、风格或标签…" />
            </label>
          </div>

          {availableTags.length > 0 && (
            <div className="library-tag-filter-row" role="group" aria-label="按标签筛选音色">
              <button
                type="button"
                className={selectedTag === "" ? "library-tag-chip active" : "library-tag-chip"}
                onClick={() => setSelectedTag("")}
              >
                全部标签
              </button>
              {(showAllTags ? availableTags : availableTags.slice(0, 14)).map(({ tag, count }) => (
                <button
                  key={tag}
                  type="button"
                  className={selectedTag === tag ? "library-tag-chip active" : "library-tag-chip"}
                  onClick={() => setSelectedTag((curr) => (curr === tag ? "" : tag))}
                >
                  {tag}
                  <span>{count}</span>
                </button>
              ))}
              {availableTags.length > 14 && (
                <button
                  type="button"
                  className="library-tag-chip"
                  onClick={() => setShowAllTags((v) => !v)}
                >
                  {showAllTags ? "收起标签" : `展开全部 (+${availableTags.length - 14})`}
                </button>
              )}
            </div>
          )}

          {message && <p className="status-message" role="status">{message}</p>}

          {loading ? (
            <LoadingState rows={6} label="正在加载音色库" />
          ) : (
            <div className="voice-library-grid">
              {visible.map((item) => (
                <article key={item.id} className={`library-card ${voiceToneClass(item)}`}>
                  <div className="library-card-head">
                    <span className="voice-avatar">{item.name.slice(0, 1)}</span>
                    <div className="library-card-title">
                      <h2>{item.name}</h2>
                      <span className="asset-kind">{voiceTypeLabel(item)} · {item.language === "en" ? "English" : "中文"}</span>
                    </div>
                    <button
                      type="button"
                      className={item.favorite ? "favorite-button active" : "favorite-button"}
                      onClick={() => void favorite(item)}
                      aria-label={item.favorite ? "取消收藏" : "收藏"}
                    >
                      <Heart size={15} fill={item.favorite ? "currentColor" : "none"} />
                    </button>
                  </div>

                  <p className="library-card-desc">{item.description}</p>

                  <div className="record-tags">
                    {item.tags.slice(0, 6).map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        className={selectedTag === tag ? "record-tag-btn active" : "record-tag-btn"}
                        onClick={() => setSelectedTag((curr) => (curr === tag ? "" : tag))}
                        title={`按「${tag}」筛选`}
                      >
                        {tag}
                      </button>
                    ))}
                    {item.kind === "clone" && <em className="verified"><BadgeCheck size={12} />已授权</em>}
                  </div>

                  <div className="library-actions">
                    <div className="library-actions-left">
                      <VoicePreviewButton voiceId={item.id} initialUrl={item.previewAudioUrl} compact />
                      {item.kind === "clone" && item.sampleAudioUrl && <SampleAudioButton url={item.sampleAudioUrl} compact />}
                    </div>
                    <div className="library-actions-right">
                      {!item.protected && (
                        <button type="button" onClick={() => beginEdit(item)} aria-label={`修改 ${item.name}`} title="修改名称和备注">
                          <Pencil size={14} />
                        </button>
                      )}
                      {!item.protected && (
                        <button type="button" className="danger-hover" onClick={() => { setRemoveNeedsForce(false); setRemoving(item); }} aria-label={`删除 ${item.name}`} title="删除音色">
                          <Trash2 size={14} />
                        </button>
                      )}
                      <Link className="use-voice-link" href={`/?panel=synthesis&voiceId=${encodeURIComponent(item.id)}`}>
                        用于创作 →
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {!loading && !visible.length && (
            <div className="page-empty">
              <Library size={26} />
              <strong>没有找到匹配的音色</strong>
              <span>调整分类或搜索词，也可以去创作台设计新声音。</span>
              <Link className="button primary compact-btn" href="/?panel=design">去设计音色</Link>
            </div>
          )}
        </div>
      </div>

      {editing && (
        <div className="modal-backdrop" onMouseDown={() => setEditing(null)}>
          <div className="modal-panel" role="dialog" aria-modal="true" aria-label="修改音色信息" onMouseDown={(event) => event.stopPropagation()}>
            <header className="modal-head">
              <div>
                <h2>修改音色名称与备注</h2>
                <p>更新本地音色库中的名称与使用说明。</p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setEditing(null)} aria-label="关闭编辑">
                <X size={17} />
              </button>
            </header>
            <div className="modal-form-body">
              <label className="studio-field">
                <span>音色名称</span>
                <input ref={editNameInput} value={editName} maxLength={80} onChange={(event) => setEditName(event.target.value)} />
              </label>
              <label className="studio-field">
                <span>使用备注</span>
                <textarea rows={3} value={editDescription} maxLength={800} onChange={(event) => setEditDescription(event.target.value)} placeholder="记录适合的场景、情绪或用途" />
              </label>
              <div className="studio-field">
                <span>音色标签（最多 8 个）</span>
                <div className="voice-tag-editor">
                  <div className="voice-tag-selected">
                    {editTags.map((tag) => (
                      <span key={tag} className="voice-tag-chip">
                        {tag}
                        <button type="button" onClick={() => toggleEditTag(tag)} aria-label={`移除标签 ${tag}`}><X size={11} /></button>
                      </span>
                    ))}
                    <div className="voice-tag-input-row">
                      <input
                        value={editTagInput}
                        maxLength={20}
                        onChange={(e) => setEditTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addEditTag(editTagInput);
                          }
                        }}
                        placeholder="输入标签后回车…"
                      />
                      <button type="button" className="mini-btn" disabled={!editTagInput.trim() || editTags.length >= 8} onClick={() => addEditTag(editTagInput)}>
                        <Plus size={12} />添加
                      </button>
                    </div>
                  </div>
                  <div className="voice-tag-suggestions">
                    {suggestedVoiceTags.map((tag) => (
                      <button key={tag} type="button" className={editTags.includes(tag) ? "preset-chip active" : "preset-chip"} onClick={() => toggleEditTag(tag)}>
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            <footer className="modal-foot">
              <span />
              <div className="segments-bar-group">
                <button type="button" className="button ghost compact-btn" onClick={() => setEditing(null)}>取消</button>
                <button type="button" className="button primary compact-btn" disabled={!editName.trim()} onClick={() => void saveEdit()}>
                  <Save size={14} />保存修改
                </button>
              </div>
            </footer>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={removing !== null}
        danger
        title={`删除音色“${removing?.name || ""}”及其本地样本？`}
        description={removeNeedsForce ? "该音色仍有关联作品。强制删除后历史记录会保留，但本地样本文件将被移除，此操作不可撤销。" : "删除后不可恢复，历史记录中的音色快照会保留。"}
        confirmText={removeNeedsForce ? "强制删除" : "删除"}
        onConfirm={() => void confirmRemove()}
        onCancel={() => { setRemoving(null); setRemoveNeedsForce(false); }}
      />
    </div>
  );
}
