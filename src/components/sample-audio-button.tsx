"use client";

import { useRef, useState } from "react";
import { FileAudio, Square } from "lucide-react";
import { playExclusiveAudio } from "@/lib/browser-audio";

export function SampleAudioButton({ url, compact = false }: { url: string; compact?: boolean }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  async function toggle() {
    if (!audio.current) return;
    if (playing) { audio.current.pause(); audio.current.currentTime = 0; return; }
    try {
      await playExclusiveAudio(audio.current);
    } catch {
      setPlaying(false);
    }
  }
  return <span className={compact ? "preview-control compact sample-control" : "preview-control sample-control"} title="播放克隆时保存的原始录音">
    <audio ref={audio} src={url} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
    <button type="button" onClick={toggle} aria-label={playing ? "停止原始录音" : "播放原始录音"}>{playing ? <Square size={14} fill="currentColor" /> : <FileAudio size={15} />}{!compact && <span>{playing ? "停止原声" : "播放原声"}</span>}</button>
  </span>;
}
