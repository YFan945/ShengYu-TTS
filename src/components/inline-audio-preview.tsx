"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Play, RotateCcw, X } from "lucide-react";
import { playExclusiveAudio } from "@/lib/browser-audio";

export function InlineAudioPreview({ request, disabled = false, label = "即时试听" }: { request: () => Promise<Response>; disabled?: boolean; label?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const audio = useRef<HTMLAudioElement>(null);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  async function preview() {
    setError("");
    if (url && audio.current) { await playExclusiveAudio(audio.current); return; }
    setBusy(true);
    try {
      const response = await request();
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "试听生成失败");
      }
      const next = URL.createObjectURL(await response.blob());
      setUrl(next);
      setTimeout(() => { if (audio.current) void playExclusiveAudio(audio.current); }, 20);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "试听生成失败"); }
    finally { setBusy(false); }
  }

  function close() {
    audio.current?.pause();
    if (audio.current) audio.current.currentTime = 0;
    if (url) URL.revokeObjectURL(url);
    setUrl(null); setPlaying(false);
  }

  return <span className="inline-preview" title={error}>
    <audio ref={audio} src={url || undefined} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    <button className="button ghost" type="button" onClick={preview} disabled={disabled || busy}>{busy ? <LoaderCircle className="spin" size={17} /> : error ? <RotateCcw size={17} /> : <Play size={17} fill="currentColor" />}{busy ? "正在生成" : url ? "再次播放" : label}</button>
    {(playing || url) && <button className="preview-close standalone" type="button" onClick={close} aria-label="关闭试听" title="关闭试听"><X size={16} /></button>}
    {error && <small>{error}</small>}
  </span>;
}
