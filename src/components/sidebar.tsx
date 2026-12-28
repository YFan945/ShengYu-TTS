"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AudioLines,
  Clock3,
  HardDrive,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
} from "lucide-react";

const primaryLinks = [
  { href: "/", label: "创作台", icon: AudioLines },
  { href: "/library", label: "音色库", icon: Library },
  { href: "/history", label: "生成历史", icon: Clock3 },
];

const secondaryLinks = [
  { href: "/workspace", label: "本地工作区", icon: HardDrive },
];

const SIDEBAR_KEY = "shengyu-sidebar-collapsed";

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_KEY) === "1";
      setCollapsed(saved);
      document.documentElement.dataset.sidebarCollapsed = saved ? "1" : "0";
    } catch { /* ignore */ }
  }, []);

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

  return (
    <aside className={collapsed ? "sidebar collapsed" : "sidebar"}>
      <div className="sidebar-brand-row">
        <Link href="/" className="brand" aria-label="声屿首页">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 64 64" width="32" height="32">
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

      <div className="sidebar-footer">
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
      </div>
    </aside>
  );
}
