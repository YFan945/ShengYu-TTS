"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { handleMediaPlay, stopActiveAudio } from "@/lib/browser-audio";

type VisualSettings = { theme: string; fontSize: string; appearance?: string };

// auto 模式在 JS 侧解析成 light/dark，系统切换时即时跟随；CSS 只需处理 data-appearance 一种状态。
let currentVisual: VisualSettings | null = null;

function resolveAppearance(setting?: string): "light" | "dark" {
  if (setting === "dark" || setting === "light") return setting;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function apply(settings: VisualSettings) {
  currentVisual = settings;
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.dataset.fontSize = settings.fontSize;
  document.documentElement.dataset.appearance = resolveAppearance(settings.appearance);
  try {
    localStorage.setItem("shengyu-visual-prefs", JSON.stringify({
      theme: settings.theme,
      fontSize: settings.fontSize,
      appearance: settings.appearance || "auto",
    }));
  } catch { /* ignore storage quota errors */ }
}

export function AppPreferences({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" }).then((response) => response.ok ? response.json() : null).then((body) => body?.settings && apply(body.settings)).catch(() => undefined);
    const listener = (event: Event) => apply((event as CustomEvent<VisualSettings>).detail);
    window.addEventListener("shengyu:settings", listener);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onSchemeChange = () => { if (currentVisual && currentVisual.appearance !== "dark" && currentVisual.appearance !== "light") apply(currentVisual); };
    media.addEventListener("change", onSchemeChange);
    return () => { window.removeEventListener("shengyu:settings", listener); media.removeEventListener("change", onSchemeChange); };
  }, []);
  useEffect(() => {
    void stopActiveAudio();
  }, [pathname]);
  useEffect(() => {
    const listener = (event: Event) => {
      if (event.target instanceof HTMLMediaElement) handleMediaPlay(event.target);
    };
    document.addEventListener("play", listener, true);
    return () => document.removeEventListener("play", listener, true);
  }, []);
  return children;
}
