"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AudioLines,
  Clock3,
  ExternalLink,
  HardDrive,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
} from "lucide-react";
import pkg from "../../package.json";

type UpdateState = {
  state: "idle" | "checking" | "downloading" | "downloaded" | "up-to-date" | "error";
  version: string;
  availableVersion: string | null;
  percent: number | null;
  message: string;
};

type DesktopBridge = {
  getAppInfo?: () => Promise<{ version: string; supportsUpdates: boolean; updateState: UpdateState } | null>;
  checkUpdates?: () => void;
  installUpdate?: () => void;
  onUpdateStatus?: (cb: (state: UpdateState) => void) => () => void;
};

const primaryLinks = [
  { href: "/", label: "创作台", icon: AudioLines },
  { href: "/library", label: "音色库", icon: Library },
  { href: "/history", label: "生成历史", icon: Clock3 },
];

const secondaryLinks = [
  { href: "/workspace", label: "本地工作区", icon: HardDrive },
];

const SIDEBAR_KEY = "shengyu-sidebar-collapsed";
const RELEASES_URL = "https://github.com/YFan945/ShengYu-TTS/releases";
const FALLBACK_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || pkg.version;

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [updatePopoverOpen, setUpdatePopoverOpen] = useState(false);
  const [supportsUpdates, setSupportsUpdates] = useState(false);
  const [updateState, setUpdateState] = useState<UpdateState>({
    state: "idle",
    version: FALLBACK_VERSION,
    availableVersion: null,
    percent: null,
    message: "",
  });
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_KEY) === "1";
      setCollapsed(saved);
      document.documentElement.dataset.sidebarCollapsed = saved ? "1" : "0";
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const desktop = (window as Window & { shengyuDesktop?: DesktopBridge }).shengyuDesktop;
    if (!desktop) return;
    let active = true;
    void desktop.getAppInfo?.().then((info) => {
      if (!active || !info) return;
      setSupportsUpdates(info.supportsUpdates);
      if (info.updateState) setUpdateState(info.updateState);
      else setUpdateState((prev) => ({ ...prev, version: info.version || prev.version }));
    }).catch(() => undefined);
    const unsub = desktop.onUpdateStatus?.((next) => {
      if (active && next) {
        setSupportsUpdates(true);
        setUpdateState(next);
      }
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, []);

  useEffect(() => {
    if (!updatePopoverOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setUpdatePopoverOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [updatePopoverOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key === ",") {
        event.preventDefault();
        router.push("/settings");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router]);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      document.documentElement.dataset.sidebarCollapsed = next ? "1" : "0";
      try { localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0"); } catch { /* ignore */ }
      return next;
    });
  }

  const isBusy = updateState.state === "checking" || updateState.state === "downloading";
  const isReady = updateState.state === "downloaded";
  const ringTitle = isReady
    ? `声屿 v${updateState.availableVersion || ""} 已就绪，点击安装`
    : isBusy
      ? updateState.message || "正在检查更新…"
      : `声屿 v${updateState.version} · 检查更新`;

  function handleCheckUpdates() {
    const desktop = (window as Window & { shengyuDesktop?: DesktopBridge }).shengyuDesktop;
    if (supportsUpdates && desktop?.checkUpdates) {
      desktop.checkUpdates();
    } else {
      window.open(RELEASES_URL, "_blank", "noopener,noreferrer");
    }
  }

  function handleInstallUpdate() {
    const desktop = (window as Window & { shengyuDesktop?: DesktopBridge }).shengyuDesktop;
    desktop?.installUpdate?.();
  }

  return (
    <aside className={collapsed ? "sidebar collapsed" : "sidebar"}>
      <div className="sidebar-brand-row">
        <Link href="/" className="brand" aria-label="声屿首页">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 64 64" width="38" height="38">
              <rect width="64" height="64" rx="20" fill="#EFEDFF" />
              <path d="M15 33c5 0 5-14 10-14s5 27 10 27 5-22 10-22 5 9 9 9" fill="none" stroke="#6C5CE7" strokeWidth="5" strokeLinecap="round" />
              <circle cx="49" cy="17" r="5" fill="#42B7A0" />
            </svg>
          </span>
          <span className="brand-text">
            <strong>声屿</strong>
            <small>Voice Studio</small>
          </span>
        </Link>
        <button
          type="button"
          className="sidebar-collapse-btn"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "展开侧边栏" : "折叠侧边栏"}
          title={collapsed ? "展开侧边栏" : "折叠侧边栏"}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      <nav className="main-nav" aria-label="主导航">
        <div className="nav-group">
          <span className="nav-group-label">创作空间</span>
          {primaryLinks.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={pathname === href ? "active" : ""}
              aria-current={pathname === href ? "page" : undefined}
              title={label}
            >
              <Icon size={17} strokeWidth={1.85} />
              <span>{label}</span>
            </Link>
          ))}
        </div>
        <div className="nav-group">
          <span className="nav-group-label">资源与空间</span>
          {secondaryLinks.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={pathname === href ? "active" : ""}
              aria-current={pathname === href ? "page" : undefined}
              title={label}
            >
              <Icon size={17} strokeWidth={1.85} />
              <span>{label}</span>
            </Link>
          ))}
          <Link
            href="/settings"
            className={pathname === "/settings" ? "mobile-settings-link active" : "mobile-settings-link"}
            aria-current={pathname === "/settings" ? "page" : undefined}
            title="设置"
          >
            <Settings size={17} strokeWidth={1.85} />
            <span>设置</span>
          </Link>
        </div>
      </nav>

      <div className="sidebar-footer" ref={popoverRef}>
        {updatePopoverOpen && (
          <div className="sidebar-update-popover" role="dialog" aria-label="版本与更新">
            <div className="update-pop-head">
              <strong>声屿 Voice Studio</strong>
              <span className="update-pop-ver">v{updateState.version}</span>
            </div>
            <p className={`update-pop-status ${updateState.state}`}>
              {updateState.message || (supportsUpdates ? "点击下方按钮检查新版本" : "可前往 GitHub 查看最新发行版")}
            </p>
            <div className="update-pop-actions">
              {isReady ? (
                <button type="button" className="button primary compact-btn" onClick={handleInstallUpdate}>
                  重启并安装 v{updateState.availableVersion}
                </button>
              ) : (
                <button type="button" className="button ghost compact-btn" disabled={isBusy} onClick={handleCheckUpdates}>
                  {supportsUpdates ? <RefreshCw size={13} className={isBusy ? "spin" : ""} /> : <ExternalLink size={13} />}
                  {isBusy ? "正在检查…" : supportsUpdates ? "检查更新" : "查看发行版"}
                </button>
              )}
            </div>
          </div>
        )}

        <div className="sidebar-footer-row">
          <Link
            href="/settings"
            className={pathname === "/settings" ? "sidebar-settings-btn active" : "sidebar-settings-btn"}
            aria-current={pathname === "/settings" ? "page" : undefined}
            title="设置 (Ctrl+,)"
          >
            <Settings size={17} strokeWidth={1.85} />
            <span>设置</span>
            <kbd className="sidebar-kbd">Ctrl+,</kbd>
          </Link>

          <button
            type="button"
            className={`sidebar-update-ring ${isBusy ? "busy" : ""} ${isReady ? "ready" : ""} ${updatePopoverOpen ? "open" : ""}`}
            onClick={() => setUpdatePopoverOpen((v) => !v)}
            aria-label={ringTitle}
            aria-expanded={updatePopoverOpen}
            title={ringTitle}
          >
            {isBusy ? (
              <svg
                viewBox="0 0 32 32"
                width="24"
                height="24"
                className="sidebar-update-spinner"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="shengyu-update-spin-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="var(--coral)" stopOpacity="1" />
                    <stop offset="65%" stopColor="var(--coral)" stopOpacity="0.45" />
                    <stop offset="100%" stopColor="var(--coral)" stopOpacity="0.06" />
                  </linearGradient>
                </defs>
                <circle
                  cx="16"
                  cy="16"
                  r="11"
                  fill="none"
                  stroke="var(--coral)"
                  strokeOpacity="0.16"
                  strokeWidth="2.8"
                />
                <path
                  d="M16 5 A11 11 0 1 1 5.8 20.2"
                  fill="none"
                  stroke="url(#shengyu-update-spin-grad)"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg
                viewBox="0 0 36 36"
                width="34"
                height="34"
                className="sidebar-update-svg"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="shengyu-badge-bg" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="var(--surface)" />
                    <stop offset="100%" stopColor="var(--coral-soft)" />
                  </linearGradient>
                </defs>
                <circle cx="18" cy="18" r="17" fill="url(#shengyu-badge-bg)" />
                {/* 外环圆弧 + 顺势上扬箭头 */}
                <path
                  d="M21.4 9.2 A9.4 9.4 0 1 0 26.8 15.2"
                  fill="none"
                  stroke="var(--coral)"
                  strokeWidth="2.35"
                  strokeLinecap="round"
                />
                <path
                  d="M11.6 22.8 C15.2 23.6 18 21.4 18 17.6 L18 13.8"
                  fill="none"
                  stroke="var(--coral)"
                  strokeWidth="2.35"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M14.7 16.5 L18 13.2 L21.3 16.5"
                  fill="none"
                  stroke="var(--coral)"
                  strokeWidth="2.35"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* 右上缺口四角星芒 */}
                <path
                  d="M25.2 8.2 L26.0 10.2 L28.0 11.0 L26.0 11.8 L25.2 13.8 L24.4 11.8 L22.4 11.0 L24.4 10.2 Z"
                  fill="var(--tab-2)"
                />
              </svg>
            )}
            {isReady && <i className="update-dot" aria-hidden="true" />}
          </button>
        </div>
      </div>
    </aside>
  );
}
