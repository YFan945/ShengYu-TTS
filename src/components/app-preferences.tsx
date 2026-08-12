"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { handleMediaPlay, stopActiveAudio } from "@/lib/browser-audio";

type VisualSettings = { theme: string; fontSize: string };

function apply(settings: VisualSettings) {
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.dataset.fontSize = settings.fontSize;
}

export function AppPreferences({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  useEffect(() => {
    fetch("/api/settings").then((response) => response.ok ? response.json() : null).then((body) => body?.settings && apply(body.settings)).catch(() => undefined);
    const listener = (event: Event) => apply((event as CustomEvent<VisualSettings>).detail);
    window.addEventListener("shengyu:settings", listener);
    return () => window.removeEventListener("shengyu:settings", listener);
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
