"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ArrowDownToLine, GitCompareArrows, Pause, Play, Repeat1, Volume2, X } from "lucide-react";
import { playExclusiveAudio } from "@/lib/browser-audio";

export interface DockTrack {
  id: string;
  title: string;
  subtitle: string;
  src: string;
  format?: string;
  downloadUrl?: string;
}

interface AudioDockContextValue {
  track: DockTrack | null;
  playing: boolean;
  comparePair: DockTrack[];
  compareOpen: boolean;
  playTrack: (next: DockTrack) => void;
  loadTrack: (next: DockTrack) => void;
  clearTrackIfMatches: (ids: string[]) => void;
  togglePlay: () => void;
  setComparePair: (pair: DockTrack[]) => void;
  setCompareOpen: (open: boolean) => void;
  setDockVisible: (visible: boolean) => void;
}

const AudioDockContext = createContext<AudioDockContextValue | null>(null);

const SPEEDS = [1, 1.25, 1.5, 2, 0.75] as const;
const BAR_COUNT = 48;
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

export function useAudioDock() {
  const ctx = useContext(AudioDockContext);
  if (!ctx) throw new Error("useAudioDock must be used within AudioDockProvider");
  return ctx;
}

export function AudioDockProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [track, setTrack] = useState<DockTrack | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [loop, setLoop] = useState(false);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const [comparePair, setComparePair] = useState<DockTrack[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [dockVisible, setDockVisible] = useState(false);
  const [autoPlayNonce, setAutoPlayNonce] = useState(0);

  const audioRef = useRef<HTMLAudioElement>(null);
  const trackRailRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const trackRef = useRef<DockTrack | null>(null);
  const lastAutoPlayNonceRef = useRef(0);
  const speed = SPEEDS[speedIndex];
  const speedRef = useRef(speed);
  useEffect(() => { speedRef.current = speed; }, [speed]);
  useEffect(() => { trackRef.current = track; }, [track]);

  useEffect(() => {
    if (!track?.src) {
      setPeaks(null);
      setCurrentTime(0);
      setDuration(0);
      setPlaying(false);
      return;
    }
    const cached = waveformCache.get(track.src) || null;
    setPeaks(cached);
    if (cached) return;
    const controller = new AbortController();
    void decodePeaks(track.src, controller.signal).then((result) => {
      if (!controller.signal.aborted && result) setPeaks(result);
    });
    return () => controller.abort();
  }, [track?.src]);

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
  }, [speed, track?.src]);

  useEffect(() => {
    if (autoPlayNonce === 0 || autoPlayNonce === lastAutoPlayNonceRef.current || !track?.src) return;
    lastAutoPlayNonceRef.current = autoPlayNonce;
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = speedRef.current;
    void playExclusiveAudio(el).catch(() => setPlaying(false));
  }, [autoPlayNonce, track?.src]);

  const loadTrack = useCallback((next: DockTrack) => {
    const current = trackRef.current;
    if (current?.id === next.id && current.src === next.src) return;
    trackRef.current = next;
    setTrack(next);
  }, []);

  const playTrack = useCallback((next: DockTrack) => {
    const current = trackRef.current;
    if (current?.id === next.id && current.src === next.src) {
      const el = audioRef.current;
      if (el) {
        if (!el.paused) el.pause();
        else {
          el.playbackRate = speedRef.current;
          void playExclusiveAudio(el).catch(() => setPlaying(false));
        }
      }
      return;
    }
    trackRef.current = next;
    setTrack(next);
    setCurrentTime(0);
    setDuration(0);
    setAutoPlayNonce((n) => n + 1);
  }, []);

  const togglePlay = useCallback(() => {
    const el = audioRef.current;
    if (!el || !track?.src) return;
    if (!el.paused) {
      el.pause();
      return;
    }
    el.playbackRate = speed;
    void playExclusiveAudio(el).catch(() => setPlaying(false));
  }, [speed, track?.src]);

  const clearTrackIfMatches = useCallback((ids: string[]) => {
    const current = trackRef.current;
    if (!current || !ids.includes(current.id)) return;
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    trackRef.current = null;
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setTrack(null);
  }, []);

  const value = useMemo<AudioDockContextValue>(() => ({
    track,
    playing,
    comparePair,
    compareOpen,
    playTrack,
    loadTrack,
    clearTrackIfMatches,
    togglePlay,
    setComparePair: (pair) => {
      setComparePair(pair);
      if (pair.length < 2) setCompareOpen(false);
    },
    setCompareOpen,
    setDockVisible,
  }), [track, playing, comparePair, compareOpen, playTrack, loadTrack, clearTrackIfMatches, togglePlay]);

  function seekToClientX(clientX: number) {
    const rail = trackRailRef.current;
    const audio = audioRef.current;
    if (!rail || !audio || !duration) return;
    const rect = rail.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    audio.currentTime = ratio * duration;
    setCurrentTime(audio.currentTime);
  }

  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;
  const fallbackBars = useMemo(
    () => Array.from({ length: BAR_COUNT }, (_, i) => 0.25 + Math.abs(Math.sin(i * 0.52) * Math.cos(i * 0.19)) * 0.65),
    [],
  );
  const bars = peaks || fallbackBars;

  const showDock = (pathname === "/" && dockVisible) || (pathname === "/history" && Boolean(track));

  useEffect(() => {
    if (!showDock && audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
  }, [showDock]);

  const dismissHistoryDock = useCallback(() => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    trackRef.current = null;
    setPlaying(false);
    setCurrentTime(0);
    setTrack(null);
  }, []);

  useEffect(() => {
    if (!showDock || !track?.src) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON" ||
        tag === "A" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        togglePlay();
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const el = audioRef.current;
        if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
        event.preventDefault();
        const delta = event.key === "ArrowRight" ? 5 : -5;
        el.currentTime = Math.max(0, Math.min(el.duration, el.currentTime + delta));
        setCurrentTime(el.currentTime);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showDock, track?.src, togglePlay]);

  return (
    <AudioDockContext.Provider value={value}>
      {children}
      <audio
        ref={audioRef}
        src={track?.src || undefined}
        loop={loop}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { if (!loop) { setPlaying(false); setCurrentTime(0); } }}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => { if (!draggingRef.current) setCurrentTime(e.currentTarget.currentTime); }}
      />
      {showDock && pathname === "/" && compareOpen && comparePair.length === 2 && (
        <div className="dock-ab-bar" role="region" aria-label="A/B 版本对比">
          <div className="dock-ab-inner">
            <div className="dock-ab-head">
              <span className="dock-ab-badge">A / B 对比</span>
              <small>点击切换试听两个版本</small>
            </div>
            <div className="dock-ab-slots">
              {comparePair.map((item, idx) => {
                const isActive = track?.id === item.id && playing;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={isActive ? "dock-ab-slot active" : "dock-ab-slot"}
                    onClick={() => playTrack(item)}
                  >
                    <b>{idx === 0 ? "A" : "B"}</b>
                    <span>
                      <strong>{item.title}</strong>
                      <small>{item.subtitle}</small>
                    </span>
                    {isActive ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
                  </button>
                );
              })}
            </div>
            <button type="button" className="dock-icon-btn" onClick={() => setCompareOpen(false)} aria-label="收起 A/B 对比">
              <X size={15} />
            </button>
          </div>
        </div>
      )}
      {showDock && (
      <footer className={track ? "global-audio-dock" : "global-audio-dock idle"} aria-label="全局音频播放栏">
        <div className="dock-track-meta">
          <button
            type="button"
            className="dock-play-btn"
            disabled={!track?.src}
            onClick={togglePlay}
            aria-label={playing ? "暂停播放" : "开始播放"}
            title={playing ? "暂停" : "播放"}
          >
            {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          </button>
          <div className="dock-copy">
            <strong>{track ? track.title : "声屿音频播放栏"}</strong>
            <small>{track ? `${track.subtitle}${track.format ? ` · ${track.format.toUpperCase()}` : ""}` : "生成音频或点击任意试听即可在此控制播放"}</small>
          </div>
        </div>

        <div className="dock-scrubber-wrap">
          <span className="dock-time">{formatTime(currentTime)}</span>
          <div
            ref={trackRailRef}
            className={playing ? "dock-waveform is-playing" : "dock-waveform"}
            role="slider"
            tabIndex={track ? 0 : -1}
            aria-label="播放进度"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            onPointerDown={(e) => {
              if (!track?.src) return;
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
              const el = audioRef.current;
              if (!el || !duration) return;
              if (e.key === "ArrowRight") { e.preventDefault(); el.currentTime = Math.min(duration, el.currentTime + 3); setCurrentTime(el.currentTime); }
              if (e.key === "ArrowLeft") { e.preventDefault(); el.currentTime = Math.max(0, el.currentTime - 3); setCurrentTime(el.currentTime); }
            }}
          >
            {bars.map((height, index) => {
              const barRatio = (index + 0.5) / bars.length;
              const played = Boolean(track) && barRatio <= progress;
              return (
                <i
                  key={index}
                  className={played ? "played" : ""}
                  style={{ height: `${Math.round(height * 100)}%` }}
                />
              );
            })}
          </div>
          <span className="dock-time">{formatTime(duration)}</span>
        </div>

        <div className="dock-controls">
          <button
            type="button"
            className={loop ? "dock-icon-btn active" : "dock-icon-btn"}
            disabled={!track?.src}
            onClick={() => setLoop((v) => !v)}
            title={loop ? "关闭单曲循环" : "开启单曲循环"}
            aria-label={loop ? "关闭单曲循环" : "开启单曲循环"}
            aria-pressed={loop}
          >
            <Repeat1 size={15} />
          </button>
          <button
            type="button"
            className="dock-speed-btn"
            onClick={() => setSpeedIndex((idx) => (idx + 1) % SPEEDS.length)}
            title="切换倍速（空格播放/暂停，左右方向键快退/快进 5 秒）"
            aria-label={`播放倍速 ${speed} 倍`}
          >
            {speed}×
          </button>
          {comparePair.length === 2 && (
            <button
              type="button"
              className={compareOpen ? "dock-ab-toggle active" : "dock-ab-toggle"}
              onClick={() => setCompareOpen((v) => !v)}
              title="A/B 对比播放"
            >
              <GitCompareArrows size={14} />
              <span>A/B 对比</span>
            </button>
          )}
          {track?.downloadUrl ? (
            <a href={track.downloadUrl} download className="dock-icon-btn" title="下载当前音频" aria-label="下载当前音频">
              <ArrowDownToLine size={15} />
            </a>
          ) : (
            <span className="dock-icon-btn muted" aria-hidden="true">
              <Volume2 size={15} />
            </span>
          )}
          {pathname === "/history" && (
            <button type="button" className="dock-icon-btn" onClick={dismissHistoryDock} title="收起播放栏" aria-label="收起播放栏">
              <X size={15} />
            </button>
          )}
        </div>
      </footer>
      )}
    </AudioDockContext.Provider>
  );
}
