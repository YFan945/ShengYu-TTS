"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { CircleCheck, X } from "lucide-react";

type Completion = { title: string; body: string };
type DesktopWindow = Window & {
  shengyuDesktop?: { notifyAudioComplete: (title: string, body: string) => void };
};

const AudioCompletionContext = createContext<(title: string, body: string) => void>(() => {});

export function useAudioCompletion() {
  return useContext(AudioCompletionContext);
}

export function AudioCompletionProvider({ children }: { children: ReactNode }) {
  const [completion, setCompletion] = useState<Completion | null>(null);
  const notify = useCallback((title: string, body: string) => {
    setCompletion({ title, body });
    const desktop = (window as DesktopWindow).shengyuDesktop;
    if (desktop) desktop.notifyAudioComplete(title, body);
  }, []);

  useEffect(() => {
    if (!completion) return;
    const timer = window.setTimeout(() => setCompletion(null), 7000);
    return () => window.clearTimeout(timer);
  }, [completion]);

  return (
    <AudioCompletionContext.Provider value={notify}>
      {children}
      <div role="status" aria-live="polite">
        {completion && (
          <div className="feedback-toast audio-completion">
            <CircleCheck size={20} aria-hidden="true" />
            <div>
              <strong>{completion.title}</strong>
              <div>{completion.body}</div>
            </div>
            <button type="button" aria-label="关闭完成通知" onClick={() => setCompletion(null)}>
              <X size={16} />
            </button>
          </div>
        )}
      </div>
    </AudioCompletionContext.Provider>
  );
}
