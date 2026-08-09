"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  Database,
  FileAudio,
  FolderOpen,
  HardDrive,
  Import,
  RefreshCcw,
  Trash2,
  Waves,
} from "lucide-react";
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

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/workspace");
      if (response.ok) setStats(await response.json());
      else setMessage("工作区信息暂时无法读取，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function openFolder() {
    const response = await fetch("/api/workspace/open", { method: "POST" });
    const body = await response.json();
    setMessage(response.ok ? "已打开本地数据目录" : body.error);
  }

  async function cleanup(action: "expired" | "trash" | "previews" | "failed") {
    if (
      (action === "trash" || action === "previews") &&
      !confirm(
        action === "trash"
          ? `永久删除回收站中的 ${stats?.counts.trash || 0} 条记录？`
          : "删除全部固定试听缓存？下次试听需重新生成。",
      )
    )
      return;

    setBusy(true);
    const response = await fetch("/api/workspace/cleanup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const body = await response.json();
    setMessage(
      response.ok
        ? `清理完成${typeof body.count === "number" ? `，处理 ${body.count} 项` : ""}`
        : body.error,
    );
    setBusy(false);
    await load();
  }

  async function restore(selected: File) {
    if (!confirm("将以合并方式恢复备份，现有数据不会被覆盖。继续？")) return;
    setBusy(true);
    const form = new FormData();
    form.set("file", selected);
    const response = await fetch("/api/workspace/restore", { method: "POST", body: form });
    const body = await response.json();
    setMessage(
      response.ok
        ? `备份已合并恢复：${body.restored.projects} 个项目、${body.restored.voices} 个音色、${body.restored.generations} 条记录`
        : body.error,
    );
    setBusy(false);
    await load();
  }

  const cards = stats
    ? [
        { label: "数据库", value: size(stats.bytes.database), note: `${stats.counts.projects} 个项目`, icon: Database },
        { label: "生成音频", value: size(stats.bytes.audio), note: `${stats.counts.generations} 条记录`, icon: FileAudio },
        { label: "音色样本", value: size(stats.bytes.voices), note: `${stats.counts.voices} 个音色`, icon: Waves },
        { label: "试听缓存", value: size(stats.bytes.previews), note: "可安全清理", icon: Archive },
      ]
    : [];

  return (
    <div className="collection-page workspace-page">
      <header className="collection-header workspace-header">
        <div>
          <span className="eyebrow">本地工作区</span>
          <h1>管理本机保存的声音与项目</h1>
          <p>查看空间占用、备份数据、合并恢复，以及清理不再需要的文件。</p>
        </div>
        <HardDrive size={38} />
      </header>

      <section className="workspace-location">
        <div>
          <FolderOpen />
          <span>
            <small>数据位置</small>
            <strong>{stats?.dataRoot || "正在读取本地数据"}</strong>
          </span>
        </div>
        <button className="button secondary" onClick={openFolder} disabled={loading}>
          <FolderOpen size={16} />在文件资源管理器中打开
        </button>
      </section>

      {loading ? (
        <LoadingState rows={4} label="正在读取工作区统计" />
      ) : (
        <div className="workspace-stat-grid">
          {cards.map(({ label, value, note, icon: Icon }) => (
            <article key={label}>
              <Icon />
              <span>{label}</span>
              <strong>{value}</strong>
              <small>{note}</small>
            </article>
          ))}
        </div>
      )}

      <div className="workspace-grid">
        <section className="workspace-panel">
          <span className="eyebrow">备份与恢复</span>
          <h2>把整个工作区带走</h2>
          <p>
            备份包含项目、音色、授权记录、生成历史和媒体文件。最近备份：
            {stats?.lastBackupAt ? new Date(stats.lastBackupAt).toLocaleString("zh-CN") : "尚未备份"}。
          </p>
          <div>
            <a className="button primary" href="/api/workspace/backup">
              <Archive size={16} />下载 ZIP 备份
            </a>
            <button className="button ghost" onClick={() => file.current?.click()} disabled={busy}>
              <Import size={16} />导入备份
            </button>
            <input
              ref={file}
              hidden
              type="file"
              accept=".zip,application/zip"
              onChange={(event) => event.target.files?.[0] && restore(event.target.files[0])}
            />
          </div>
        </section>

        <section className="workspace-panel cleanup-panel">
          <span className="eyebrow">空间整理</span>
          <h2>只清理你明确选中的内容</h2>
          <button onClick={() => cleanup("expired")} disabled={busy}>
            <RefreshCcw />清理已到期回收站<span>按 7 天规则</span>
          </button>
          <button onClick={() => cleanup("failed")} disabled={busy}>
            <Trash2 />清理失败记录<span>不影响已完成作品</span>
          </button>
          <button onClick={() => cleanup("previews")} disabled={busy}>
            <Waves />清理试听缓存<span>{stats ? size(stats.bytes.previews) : "暂无"}</span>
          </button>
          <button className="danger" onClick={() => cleanup("trash")} disabled={busy}>
            <Trash2 />清空回收站<span>{stats?.counts.trash || 0} 条</span>
          </button>
        </section>
      </div>

      {message && (
        <p className="workspace-message" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
