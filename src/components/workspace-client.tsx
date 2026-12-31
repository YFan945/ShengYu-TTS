"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, Database, FileAudio, FolderOpen, Import, RefreshCcw, Trash2, Waves } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { LoadingState } from "@/components/loading-state";

type Stats = {
  dataRoot: string;
  lastBackupAt: number | null;
  counts: { projects: number; voices: number; generations: number; trash: number };
  bytes: { database: number; audio: number; voices: number; previews: number; backups: number; trash: number };
};

function size(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

export function WorkspaceClient() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [pendingCleanup, setPendingCleanup] = useState<"trash" | "previews" | null>(null);
  const [pendingRestore, setPendingRestore] = useState<File | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/workspace", { cache: "no-store" });
      if (response.ok) setStats(await response.json());
      else setMessage("工作区信息暂时无法读取，请稍后重试。");
    } catch {
      setMessage("网络异常，工作区信息暂时无法读取。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function openFolder() {
    try {
      const response = await fetch("/api/workspace/open", { method: "POST" });
      const body = await response.json().catch(() => ({}));
      setMessage(response.ok ? "已打开本地数据目录" : body.error || "无法打开本地数据目录");
    } catch {
      setMessage("网络异常，无法打开本地数据目录");
    }
  }

  async function cleanup(action: "expired" | "trash" | "previews" | "failed", confirmed = false) {
    if (!confirmed && (action === "trash" || action === "previews")) { setPendingCleanup(action); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/workspace/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = await response.json();
      setMessage(
        response.ok && body.failures > 0
          ? "已清理 " + body.count + " 项，" + body.failures + " 项未能删除，可重试"
          : response.ok
          ? `清理完成${typeof body.count === "number" ? `，处理 ${body.count} 项` : ""}`
          : body.error,
      );
    } catch { setMessage("清理请求失败，请稍后重试。"); }
    finally { setBusy(false); }
    await load();
  }

  async function restore(selected: File) {
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", selected);
      const response = await fetch("/api/workspace/restore", { method: "POST", body: form });
      const body = await response.json();
      setMessage(
        response.ok
          ? `备份已合并恢复：${body.restored.projects} 个项目、${body.restored.voices} 个音色、${body.restored.generations} 条记录`
          : body.error,
      );
    } catch { setMessage("恢复请求失败，请稍后重试。"); }
    finally { setBusy(false); }
    await load();
  }

  const totalBytes = stats
    ? Math.max(1, stats.bytes.database + stats.bytes.audio + stats.bytes.voices + stats.bytes.previews)
    : 1;

  const cards = stats
    ? [
        { label: "生成音频", bytes: stats.bytes.audio, value: size(stats.bytes.audio), note: `${stats.counts.generations} 条记录`, color: "var(--coral)", icon: FileAudio },
        { label: "音色样本", bytes: stats.bytes.voices, value: size(stats.bytes.voices), note: `${stats.counts.voices} 个音色`, color: "var(--sky)", icon: Waves },
        { label: "试听缓存", bytes: stats.bytes.previews, value: size(stats.bytes.previews), note: "可安全清理", color: "var(--sage)", icon: Archive },
        { label: "数据库", bytes: stats.bytes.database, value: size(stats.bytes.database), note: `${stats.counts.projects} 个项目`, color: "var(--ochre)", icon: Database },
      ]
    : [];

  return (
    <div className="page-shell">
      <header className="page-topbar">
        <div className="page-topbar-title">
          <h1>本地工作区</h1>
          <p>查看本机空间占用、打包备份、合并恢复以及安全清理缓存</p>
        </div>
        <button type="button" className="button ghost compact-btn" onClick={() => void openFolder()} disabled={loading}>
          <FolderOpen size={14} />打开本地目录
        </button>
      </header>

      <div className="page-scroll-body">
        <div className="collection-container narrow">
          <section className="workspace-location">
            <div>
              <span className="voice-avatar"><FolderOpen size={16} /></span>
              <span>
                <small>本机数据位置</small>
                <strong>{stats?.dataRoot || "正在读取本地数据"}</strong>
              </span>
            </div>
            <button type="button" className="button secondary compact-btn" onClick={() => void openFolder()} disabled={loading}>
              <FolderOpen size={14} />在文件资源管理器中打开
            </button>
          </section>

          {loading ? (
            <LoadingState rows={4} label="正在读取工作区统计" />
          ) : (
            <section className="storage-card">
              <div className="storage-card-head">
                <strong>本地存储占用分布</strong>
                <span>共 {size(stats ? stats.bytes.database + stats.bytes.audio + stats.bytes.voices + stats.bytes.previews : 0)}</span>
              </div>
              <div className="storage-bar" aria-hidden="true">
                {cards.filter((item) => item.bytes > 0).map((item) => (
                  <i key={item.label} style={{ width: `${Math.max(2, (item.bytes / totalBytes) * 100)}%`, background: item.color }} title={`${item.label} ${item.value}`} />
                ))}
              </div>
              <div className="workspace-stat-grid">
                {cards.map(({ label, value, note, color }) => (
                  <article key={label}>
                    <span><i style={{ background: color }} />{label}</span>
                    <strong>{value}</strong>
                    <small>{note}</small>
                  </article>
                ))}
              </div>
            </section>
          )}

          <div className="workspace-grid">
            <section className="workspace-panel">
              <span className="eyebrow">备份与恢复</span>
              <h2>把整个工作区打包带走</h2>
              <p>
                备份包含项目、音色、授权记录、生成历史和媒体文件。最近备份：
                {stats?.lastBackupAt ? new Date(stats.lastBackupAt).toLocaleString("zh-CN") : "尚未备份"}。
              </p>
              <div className="workspace-panel-actions">
                <a className="button primary compact-btn" href="/api/workspace/backup">
                  <Archive size={14} />下载 ZIP 备份
                </a>
                <button type="button" className="button ghost compact-btn" onClick={() => file.current?.click()} disabled={busy}>
                  <Import size={14} />导入并合并
                </button>
                <input
                  ref={file}
                  hidden
                  type="file"
                  accept=".zip,application/zip"
                  onChange={(event) => { const selected = event.target.files?.[0]; event.target.value = ""; if (selected) setPendingRestore(selected); }}
                />
              </div>
            </section>

            <section className="workspace-panel cleanup-panel">
              <span className="eyebrow">空间整理</span>
              <h2>只清理你明确选中的内容</h2>
              <button type="button" onClick={() => void cleanup("expired")} disabled={busy}>
                <RefreshCcw size={14} />清理已到期回收站<span>按 7 天规则</span>
              </button>
              <button type="button" onClick={() => void cleanup("failed")} disabled={busy}>
                <Trash2 size={14} />清理失败记录<span>移除报错条目</span>
              </button>
              <button type="button" onClick={() => void cleanup("previews")} disabled={busy}>
                <Waves size={14} />清理试听缓存<span>{stats ? size(stats.bytes.previews) : "暂无"}</span>
              </button>
              <button type="button" className="danger" onClick={() => void cleanup("trash")} disabled={busy}>
                <Trash2 size={14} />清空回收站<span>{stats?.counts.trash || 0} 条</span>
              </button>
            </section>
          </div>

          {message && <p className="status-message" role="status">{message}</p>}
        </div>
      </div>

      <ConfirmDialog
        open={pendingCleanup !== null}
        danger={pendingCleanup === "trash"}
        title={pendingCleanup === "trash" ? `永久删除回收站中的 ${stats?.counts.trash || 0} 条记录？` : "删除全部固定试听缓存？"}
        description={pendingCleanup === "trash" ? "回收站内容将被永久删除，无法恢复。" : "删除后下次试听需要重新生成，耗时并消耗额度。"}
        confirmText={pendingCleanup === "trash" ? "永久删除" : "删除缓存"}
        onConfirm={() => { const action = pendingCleanup; setPendingCleanup(null); if (action) void cleanup(action, true); }}
        onCancel={() => setPendingCleanup(null)}
      />
      <ConfirmDialog
        open={pendingRestore !== null}
        title="以合并方式恢复备份？"
        description="备份中的项目、音色与历史会合并进当前数据，现有内容不会被覆盖。"
        confirmText="开始恢复"
        onConfirm={() => { const selected = pendingRestore; setPendingRestore(null); if (selected) void restore(selected); }}
        onCancel={() => setPendingRestore(null)}
      />
    </div>
  );
}
