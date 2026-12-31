"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Play, RotateCcw, X } from "lucide-react";
import { useAudioCompletion } from "@/components/audio-completion-provider";
import { playExclusiveAudio } from "@/lib/browser-audio";

export function InlineAudioPreview({ request, disabled = false, label = "即时试听", cacheKey }: {
  request: (signal: AbortSignal) => Promise<Response>;
  disabled?: boolean;
  label?: string;
  cacheKey?: string;
}) {
  const notifyAudioComplete = useAudioCompletion();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const playTimerRef = useRef<number | null>(null);
  const clearPlayTimer = () => {
    if (playTimerRef.current !== null) {
      window.clearTimeout(playTimerRef.current);
      playTimerRef.current = null;
    }
  };

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => () => { clearPlayTimer(); abortRef.current?.abort(); }, []);

  // 描述词或克隆样本变更时清空旧试听缓存，确保“即时试听”反映最新输入。
  useEffect(() => {
    clearPlayTimer();
    abortRef.current?.abort();
    abortRef.current = null;
    if (audio.current) {
      audio.current.pause();
      audio.current.currentTime = 0;
    }
    setUrl(null);
    setPlaying(false);
    setBusy(false);
    setError("");
  }, [cacheKey]);

  async function preview() {
    setError("");
    if (url && audio.current) {
      try { await playExclusiveAudio(audio.current); } catch { setError("播放失败，请重试"); }
      return;
    }
    clearPlayTimer();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    try {
      const response = await request(controller.signal);
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "试听生成失败");
      }
      const next = URL.createObjectURL(await response.blob());
      if (controller.signal.aborted) {
        URL.revokeObjectURL(next);
        return;
      }
      setUrl(next);
      notifyAudioComplete("试听生成完成", "试听音频已就绪。");
      playTimerRef.current = window.setTimeout(() => {
        playTimerRef.current = null;
        if (audio.current) {
          void playExclusiveAudio(audio.current).catch(() => setError("播放失败，请重试"));
        }
      }, 20);
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === "AbortError")) {
        setError(reason instanceof Error ? reason.message : "试听生成失败");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }

  function close() {
    clearPlayTimer();
    abortRef.current?.abort();
    abortRef.current = null;
    audio.current?.pause();
    if (audio.current) audio.current.currentTime = 0;
    setUrl(null); setPlaying(false); setBusy(false);
  }

  return <span className="inline-preview" title={error}>
    <audio ref={audio} src={url || undefined} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    <button className="button ghost" type="button" onClick={preview} disabled={disabled || busy}>{busy ? <LoaderCircle className="spin" size={17} /> : error ? <RotateCcw size={17} /> : <Play size={17} fill="currentColor" />}{busy ? "正在生成" : url ? "再次播放" : label}</button>
    {(busy || playing || url) && <button className="preview-close standalone" type="button" onClick={close} aria-label="关闭试听" title="关闭试听"><X size={16} /></button>}
    {error && <small>{error}</small>}
  </span>;
}
