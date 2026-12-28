"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CircleCheck, X } from "lucide-react";

export type NotificationMode = "background" | "never" | "always";
export type NotifyOptions = { force?: boolean };

type Completion = { id: number; title: string; body: string };
type DesktopWindow = Window & {
  shengyuDesktop?: { notifyAudioComplete: (title: string, body: string, options?: NotifyOptions) => void };
};

const AudioCompletionContext = createContext<(title: string, body: string, options?: NotifyOptions) => void>(() => {});

export function useAudioCompletion() {
  return useContext(AudioCompletionContext);
}

export function AudioCompletionProvider({ children }: { children: ReactNode }) {
  const [completion, setCompletion] = useState<Completion | null>(null);
  const modeRef = useRef<NotificationMode>("background");

  useEffect(() => {
    const applyMode = (value?: unknown) => {
      if (value === "background" || value === "never" || value === "always") {
        modeRef.current = value;
      }
    };
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => applyMode(body?.settings?.notificationMode))
      .catch(() => undefined);
    const onSettings = (event: Event) => applyMode((event as CustomEvent).detail?.notificationMode);
    window.addEventListener("shengyu:settings", onSettings);
    return () => window.removeEventListener("shengyu:settings", onSettings);
  }, []);

  const notify = useCallback((title: string, body: string, options?: NotifyOptions) => {
    const force = Boolean(options?.force);
    const mode = modeRef.current;
    if (!force && mode === "never") return;

    const isBackground = document.hidden || !document.hasFocus();
    const shouldShowInApp = force || mode === "always";
    const shouldShowSystem = force || mode === "always" || (mode === "background" && isBackground);

    if (shouldShowInApp) {
      setCompletion({ id: Date.now(), title, body });
    }

    const desktop = (window as DesktopWindow).shengyuDesktop;
    if (desktop) {
      if (force || mode !== "never") {
        desktop.notifyAudioComplete(title, body, { force });
      }
      return;
    }

    if (shouldShowSystem && typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      try {
        const n = new Notification(title, { body, icon: "/icon.svg" });
        n.onclick = () => { window.focus(); n.close(); };
      } catch {
        // Ignore browser notification errors.
      }
    }
  }, []);

  useEffect(() => {
    if (!completion) return;
    const timer = window.setTimeout(() => setCompletion(null), 6500);
    return () => window.clearTimeout(timer);
  }, [completion]);

  return (
    <AudioCompletionContext.Provider value={notify}>
      {children}
      <div role="status" aria-live="polite">
        {completion && (
          <div key={completion.id} className="feedback-toast audio-completion">
            <span className="audio-completion-icon" aria-hidden="true">
              <CircleCheck size={18} />
            </span>
            <div className="audio-completion-copy">
              <strong>{completion.title}</strong>
              <p>{completion.body}</p>
            </div>
            <button type="button" className="audio-completion-close" aria-label="关闭完成通知" onClick={() => setCompletion(null)}>
              <X size={14} />
            </button>
          </div>
        )}
      </div>
    </AudioCompletionContext.Provider>
  );
}
