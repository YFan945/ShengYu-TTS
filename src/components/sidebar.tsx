"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AudioLines, Clock3, HardDrive, Library, Settings2, Sparkles } from "lucide-react";

const links = [
  { href: "/", label: "创作台", icon: AudioLines },
  { href: "/library", label: "音色库", icon: Library },
  { href: "/history", label: "生成历史", icon: Clock3 },
  { href: "/workspace", label: "本地工作区", icon: HardDrive },
  { href: "/settings", label: "设置", icon: Settings2 },
];

export function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="sidebar">
      <Link href="/" className="brand" aria-label="声屿首页">
        <span className="brand-mark"><Sparkles size={18} /></span>
        <span><strong>声屿</strong><small>MiMo voice studio</small></span>
      </Link>
      <nav className="main-nav" aria-label="主导航">
        {links.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className={pathname === href ? "active" : ""} aria-current={pathname === href ? "page" : undefined} title={label}>
            <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
          </Link>
        ))}
      </nav>
    </aside>
  );
}
