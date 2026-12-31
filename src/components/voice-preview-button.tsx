"use client";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Play, RotateCcw, X } from "lucide-react";
import { useAudioCompletion } from "@/components/audio-completion-provider";
import { playExclusiveAudio } from "@/lib/browser-audio";

export function VoicePreviewButton({ voiceId, initialUrl, compact = false }: { voiceId: string; initialUrl: string | null; compact?: boolean }) {
  const notifyAudioComplete = useAudioCompletion();
  const [url, setUrl] = useState(initialUrl); const [busy, setBusy] = useState(false); const [playing, setPlaying] = useState(false); const [error, setError] = useState(""); const audio = useRef<HTMLAudioElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const playTimerRef = useRef<number | null>(null);
  const clearPlayTimer = () => {
    if (playTimerRef.current !== null) {
      window.clearTimeout(playTimerRef.current);
      playTimerRef.current = null;
    }
  };
  useEffect(() => {
    clearPlayTimer();
    abortRef.current?.abort();
    abortRef.current = null;
    audio.current?.pause();
    if (audio.current) audio.current.currentTime = 0;
    setUrl(initialUrl); setPlaying(false); setBusy(false); setError("");
  }, [voiceId, initialUrl]);
  useEffect(() => () => { clearPlayTimer(); abortRef.current?.abort(); }, []);
  async function play() {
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
      const response = await fetch(`/api/voices/${voiceId}/preview`, { method: "POST", signal: controller.signal });
      const body = await response.json().catch(() => ({}));
      if (controller.signal.aborted) return;
      if (!response.ok) setError(body.error || "试听生成失败");
      else {
        const sep = String(body.audioUrl || "").includes("?") ? "&" : "?";
        setUrl(`${body.audioUrl}${sep}t=${Date.now()}`);
        if (body.cached === false && body.audioUrl) notifyAudioComplete("试听生成完成", "试听音频已就绪。");
        playTimerRef.current = window.setTimeout(() => {
          playTimerRef.current = null;
          if (audio.current) {
            void playExclusiveAudio(audio.current).catch(() => setError("播放失败，请重试"));
          }
        }, 30);
      }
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
  function stop() { clearPlayTimer(); abortRef.current?.abort(); abortRef.current = null; audio.current?.pause(); if (audio.current) audio.current.currentTime = 0; setPlaying(false); setBusy(false); }
  return <span className={compact ? "preview-control compact" : "preview-control"} title={error || "播放固定试听文案"}>
    <audio ref={audio} src={url || undefined} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    <button type="button" onClick={play} disabled={busy} aria-label={url ? "播放试听" : "生成并播放试听"}>{busy ? <LoaderCircle className="spin" size={15} /> : error ? <RotateCcw size={15} /> : <Play size={15} fill="currentColor" />}{!compact && <span>{busy ? "准备试听" : url ? "播放声音" : "生成试听"}</span>}</button>
    {(playing || busy) && <button className="preview-close" type="button" onClick={stop} aria-label="关闭试听" title="关闭试听"><X size={15} /></button>}
  </span>;
}
