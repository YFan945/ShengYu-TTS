"use client";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Play, RotateCcw, X } from "lucide-react";
import { playExclusiveAudio } from "@/lib/browser-audio";

export function VoicePreviewButton({ voiceId, initialUrl, compact = false }: { voiceId: string; initialUrl: string | null; compact?: boolean }) {
  const [url, setUrl] = useState(initialUrl); const [busy, setBusy] = useState(false); const [playing, setPlaying] = useState(false); const [error, setError] = useState(""); const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    audio.current?.pause();
    if (audio.current) audio.current.currentTime = 0;
    setUrl(initialUrl); setPlaying(false); setBusy(false); setError("");
  }, [voiceId, initialUrl]);
  async function play() {
    setError("");
    if (url && audio.current) { await playExclusiveAudio(audio.current); return; }
    setBusy(true);
    const response = await fetch(`/api/voices/${voiceId}/preview`, { method: "POST" }); const body = await response.json().catch(() => ({}));
    if (!response.ok) setError(body.error || "试听生成失败");
    else { setUrl(`${body.audioUrl}?t=${Date.now()}`); setTimeout(() => { if (audio.current) void playExclusiveAudio(audio.current); }, 30); }
    setBusy(false);
  }
  function stop() { audio.current?.pause(); if (audio.current) audio.current.currentTime = 0; setPlaying(false); }
  return <span className={compact ? "preview-control compact" : "preview-control"} title={error || "播放固定试听文案"}>
    <audio ref={audio} src={url || undefined} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    <button type="button" onClick={play} disabled={busy} aria-label={url ? "播放试听" : "生成并播放试听"}>{busy ? <LoaderCircle className="spin" size={15} /> : error ? <RotateCcw size={15} /> : <Play size={15} fill="currentColor" />}{!compact && <span>{busy ? "准备试听" : url ? "播放声音" : "生成试听"}</span>}</button>
    {playing && <button className="preview-close" type="button" onClick={stop} aria-label="关闭试听" title="关闭试听"><X size={15} /></button>}
  </span>;
}
