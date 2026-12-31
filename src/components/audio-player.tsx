"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { playExclusiveAudio } from "@/lib/browser-audio";

const SPEEDS = [1, 1.25, 1.5, 2, 0.75] as const;
const BAR_COUNT = 36;
const MAX_DECODE_BYTES = 12 * 1024 * 1024;
const waveformCache = new Map<string, number[]>();

function rememberWaveform(key: string, peaks: number[]) {
  if (waveformCache.size >= 40) {
    const oldest = waveformCache.keys().next().value;
    if (oldest) waveformCache.delete(oldest);
  }
  waveformCache.set(key, peaks);
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

async function decodePeaks(src: string, signal: AbortSignal): Promise<number[] | null> {
  const cached = waveformCache.get(src);
  if (cached) return cached;
  try {
    const response = await fetch(src, { signal });
    if (!response.ok) return null;
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_DECODE_BYTES) return null;
    const buffer = await response.arrayBuffer();
    if (signal.aborted || buffer.byteLength === 0 || buffer.byteLength > MAX_DECODE_BYTES) return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    try {
      const decoded = await ctx.decodeAudioData(buffer.slice(0));
      const channel = decoded.getChannelData(0);
      const blockSize = Math.max(1, Math.floor(channel.length / BAR_COUNT));
      const raw: number[] = [];
      let peakMax = 0.01;
      for (let i = 0; i < BAR_COUNT; i += 1) {
        const start = i * blockSize;
        const end = Math.min(channel.length, start + blockSize);
        let max = 0;
        const step = Math.max(1, Math.floor((end - start) / 64));
        for (let j = start; j < end; j += step) {
          const val = Math.abs(channel[j]);
          if (val > max) max = val;
        }
        raw.push(max);
        if (max > peakMax) peakMax = max;
      }
      const normalized = raw.map((v) => Math.max(0.16, Math.min(1, v / peakMax)));
      rememberWaveform(src, normalized);
      return normalized;
    } finally {
      await ctx.close().catch(() => undefined);
    }
  } catch {
    return null;
  }
}

export function AudioPlayer({ src, compact = false, label }: { src: string; compact?: boolean; label?: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [peaks, setPeaks] = useState<number[] | null>(() => waveformCache.get(src) || null);
  const draggingRef = useRef(false);

  const speed = SPEEDS[speedIndex];

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    const cached = waveformCache.get(src) || null;
    setPeaks(cached);
    if (cached) return;
    const controller = new AbortController();
    void decodePeaks(src, controller.signal).then((result) => {
      if (!controller.signal.aborted && result) setPeaks(result);
    });
    return () => controller.abort();
  }, [src]);

  useEffect(() => {
    const applySpeed = (raw?: string) => {
      const num = Number(raw);
      const idx = SPEEDS.findIndex((s) => s === num);
      if (idx >= 0) setSpeedIndex(idx);
    };
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => applySpeed(body?.settings?.defaultPlaybackSpeed))
      .catch(() => undefined);
    const onSettings = (event: Event) => applySpeed((event as CustomEvent).detail?.defaultPlaybackSpeed);
    window.addEventListener("shengyu:settings", onSettings);
    return () => window.removeEventListener("shengyu:settings", onSettings);
  }, []);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed, src]);

  async function togglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      return;
    }
    try {
      audio.playbackRate = speed;
      await playExclusiveAudio(audio);
    } catch {
      setPlaying(false);
    }
  }

  function seekToClientX(clientX: number) {
    const track = trackRef.current;
    const audio = audioRef.current;
    if (!track || !audio || !duration) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    audio.currentTime = ratio * duration;
    setCurrentTime(audio.currentTime);
  }

  function cycleSpeed() {
    setSpeedIndex((index) => (index + 1) % SPEEDS.length);
  }

  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;
  const visiblePeaks = peaks && compact
    ? Array.from({ length: 20 }, (_, i) => {
        const start = Math.floor((i * peaks.length) / 20);
        const end = Math.max(start + 1, Math.floor(((i + 1) * peaks.length) / 20));
        let max = 0.16;
        for (let j = start; j < end; j += 1) if (peaks[j] > max) max = peaks[j];
        return max;
      })
    : peaks;

  return (
    <div className={compact ? "audio-player compact" : "audio-player"} aria-label={label || "音频播放器"}>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setCurrentTime(0); }}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => { if (!draggingRef.current) setCurrentTime(e.currentTarget.currentTime); }}
      />
      <button
        type="button"
        className="audio-play-btn"
        onClick={() => void togglePlay()}
        aria-label={playing ? "暂停播放" : "开始播放"}
        title={playing ? "暂停" : "播放"}
      >
        {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
      </button>
      <div
        ref={trackRef}
        className={visiblePeaks ? "audio-track has-wave" : "audio-track"}
        role="slider"
        tabIndex={0}
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(currentTime)}
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          seekToClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) seekToClientX(e.clientX);
        }}
        onPointerUp={(e) => {
          if (!draggingRef.current) return;
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        onKeyDown={(e) => {
          const audio = audioRef.current;
          if (!audio || !duration) return;
          if (e.key === "ArrowRight") { e.preventDefault(); audio.currentTime = Math.min(duration, audio.currentTime + 3); setCurrentTime(audio.currentTime); }
          if (e.key === "ArrowLeft") { e.preventDefault(); audio.currentTime = Math.max(0, audio.currentTime - 3); setCurrentTime(audio.currentTime); }
        }}
      >
        {visiblePeaks ? (
          <div className="audio-wave-bars" aria-hidden="true">
            {visiblePeaks.map((height, index) => {
              const barRatio = (index + 0.5) / visiblePeaks.length;
              return <i key={index} className={barRatio <= progress ? "played" : ""} style={{ height: `${Math.round(height * 100)}%` }} />;
            })}
          </div>
        ) : (
          <div className="audio-progress-rail" aria-hidden="true">
            <span style={{ width: `${(progress * 100).toFixed(2)}%` }} />
          </div>
        )}
      </div>
      <span className="audio-time">{formatTime(currentTime)} / {formatTime(duration)}</span>
      <button type="button" className="audio-speed-btn" onClick={cycleSpeed} title="切换播放倍速" aria-label={`播放倍速 ${speed} 倍`}>
        {speed}×
      </button>
    </div>
  );
}
