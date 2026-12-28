"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Activity, ArrowDownToLine, Check, Copy, Eraser, FolderPlus, Headphones, Layers, LoaderCircle, Mic2, Music2, Play, RotateCcw, Save, Search, Sparkles, Trash2, WandSparkles, Waves, X } from "lucide-react";
import { AudioPlayer } from "@/components/audio-player";
import { ClonePanel } from "@/components/clone-panel";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { MimoConsoleLink } from "@/components/mimo-console-link";
import { InlineAudioPreview } from "@/components/inline-audio-preview";
import { ScriptSegmentsEditor } from "@/components/script-segments";
import { VoicePreviewButton } from "@/components/voice-preview-button";
import { WaveRibbon } from "@/components/wave-ribbon";
import { claimExclusiveAudio, playExclusiveAudio, playPcm16Chunk, remainingPcmPlaybackMs, stopActiveAudio, stopPcmPlayback, type PcmPlaybackState } from "@/lib/browser-audio";
import type { GenerationDto, ProjectDto, ScriptSegment, StreamEvent, VoiceAssetDto } from "@/lib/types";

type Panel = "synthesis" | "design" | "clone";
type ScriptMode = "single" | "segments";
type SaveFeedback = { tone: "success" | "warning"; text: string };
const RECENT_VOICES_KEY = "shengyu-recent-voices";
const DEFAULT_DIRECTION = "温暖、松弛，像在傍晚的电台里与一位老朋友说话；语速稍慢，句尾自然收住。";

const panels: Array<{ id: Panel; label: string; hint: string; icon: typeof Mic2 }> = [
  { id: "synthesis", label: "合成音频", hint: "使用任意已有音色", icon: Waves },
  { id: "design", label: "设计音色", hint: "用描述创造声音", icon: WandSparkles },
  { id: "clone", label: "克隆音色", hint: "使用授权声音样本", icon: Headphones },
];
const audioTags = ["开心", "悲伤", "愤怒", "温柔", "紧张", "轻笑", "大笑", "抽泣", "深呼吸", "叹气", "小声", "提高音量", "语速加快", "停顿片刻", "气声", "沙哑"];
const directorPresets: Array<{ label: string; value: string }> = [
  { label: "深夜电台", value: "温暖、松弛，像在傍晚的电台里与一位老朋友说话；语速稍慢，句尾自然收住。" },
  { label: "活力短视频", value: "节奏明快、有感染力，吐字清晰干脆，开头略微上扬吸引注意力。" },
  { label: "纪录片旁白", value: "沉稳克制、留白充分，语气客观可信，像在娓娓道来一段真实故事。" },
  { label: "温柔有声书", value: "柔和亲切，情绪随文本自然起伏，在句号和转折处轻微停顿。" },
  { label: "冷静科普", value: "理性清晰、逻辑感强，重音落在关键概念上，语速均匀稳定。" },
  { label: "轻松对话", value: "像朋友面对面聊天一样自然随性，带一点轻快笑意和口语节奏。" },
];

function kindLabel(voice: VoiceAssetDto) { return voice.kind === "preset" ? "官方预置" : voice.origin === "builtin" ? "内置设计" : voice.kind === "clone" ? "克隆音色" : "我的设计"; }

function readRecentVoices(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_VOICES_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function parseSegments(raw?: string | null): ScriptSegment[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is ScriptSegment => Boolean(item && typeof item.id === "string" && typeof item.text === "string"));
  } catch {
    return [];
  }
}

export function StudioClient() {
  const [panel, setPanel] = useState<Panel>("synthesis");
  const [scriptMode, setScriptMode] = useState<ScriptMode>("single");
  const [voices, setVoices] = useState<VoiceAssetDto[]>([]);
  const [voiceId, setVoiceId] = useState("");
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [project, setProject] = useState<ProjectDto | null>(null);
  const [deletingProject, setDeletingProject] = useState(false);
  const [text, setText] = useState("");
  const [direction, setDirection] = useState(DEFAULT_DIRECTION);
  const [segments, setSegments] = useState<ScriptSegment[]>([]);
  const [defaultPauseMs, setDefaultPauseMs] = useState(300);
  const [generatingSegmentId, setGeneratingSegmentId] = useState<string | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState("");
  const [segmentFailures, setSegmentFailures] = useState<Record<string, string>>({});
  const stopBatch = useRef(false);
  const [mergingSegments, setMergingSegments] = useState(false);

  const [query, setQuery] = useState(""); const [origin, setOrigin] = useState(""); const [gender, setGender] = useState(""); const [language, setLanguage] = useState("");
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [design, setDesign] = useState({ age: "二十多岁", gender: "女性", texture: "清澈、带一点空气感", emotion: "亲切而笃定", pace: "舒缓自然", role: "深夜电台主播" });
  const [designPrompt, setDesignPrompt] = useState(""); const [format, setFormat] = useState<"wav" | "mp3">("wav"); const [results, setResults] = useState<GenerationDto[]>([]); const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false); const [instantActive, setInstantActive] = useState(false); const [message, setMessage] = useState("");
  const [health, setHealth] = useState<{ configured: boolean; reachable: boolean; message: string } | null>(null); const [checkingHealth, setCheckingHealth] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [designSaving, setDesignSaving] = useState(false); const [designLocked, setDesignLocked] = useState(false); const [designFeedback, setDesignFeedback] = useState<SaveFeedback | null>(null);
  const textArea = useRef<HTMLTextAreaElement>(null); const playback = useRef<PcmPlaybackState>({ nextTime: 0, carryByte: null });
  const previewAbort = useRef<AbortController | null>(null); const previewAudio = useRef<HTMLAudioElement | null>(null);
  const pcmDoneTimer = useRef<number | null>(null);
  const lastSavedDigest = useRef("");
  const draftQueue = useRef(Promise.resolve());
  const projectTransition = useRef(false);
  const [changingProject, setChangingProject] = useState(false);
  const [saveError, setSaveError] = useState("");
  const historyRequest = useRef(0);
  const designSaveGuard = useRef(false);
  const selectedVoice = voices.find((item) => item.id === voiceId) || null;
  const composedPrompt = useMemo(() => designPrompt || `${design.age}的${design.gender}声音，${design.texture}；说话${design.emotion}，节奏${design.pace}，像一位${design.role}。`, [design, designPrompt]);

  const recordRecentVoice = useCallback((id: string) => {
    const next = [id, ...readRecentVoices().filter((v) => v !== id)].slice(0, 8);
    try { localStorage.setItem(RECENT_VOICES_KEY, JSON.stringify(next)); } catch { /* ignore storage quota errors */ }
    setRecentIds(next);
  }, []);

  const checkHealth = useCallback(async () => {
    setCheckingHealth(true);
    try {
      const response = await fetch("/api/health/mimo", { cache: "no-store" });
      if (response.ok) setHealth(await response.json());
      else setHealth({ configured: true, reachable: false, message: "健康检查失败，请稍后重试" });
    } catch {
      setHealth({ configured: true, reachable: false, message: "本地服务连接失败，请刷新重试" });
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  const loadVoices = useCallback(async (preferId?: string) => {
    try {
      const response = await fetch("/api/voices", { cache: "no-store" }); if (!response.ok) return; const data = await response.json() as VoiceAssetDto[]; setVoices(data);
      const requested = preferId || new URLSearchParams(window.location.search).get("voiceId") || "";
      const next = data.find((v) => v.id === requested)?.id || data.find((v) => v.id === "system-preset-冰糖")?.id || data[0]?.id || "";
      setVoiceId((current) => {
        if (preferId && data.some((v) => v.id === preferId)) return preferId;
        return current && data.some((v) => v.id === current) ? current : next;
      });
      if (requested && !data.some((v) => v.id === requested)) setMessage("原选音色不存在，已为你切换到默认音色。");
    } catch { setMessage("音色列表加载失败，请刷新页面重试。"); }
  }, []);

  const loadHistory = useCallback(async (projectId?: string) => {
    const requestId = ++historyRequest.current;
    try {
      const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}&limit=8` : "?limit=8";
      const r = await fetch(`/api/generations${qs}`, { cache: "no-store" });
      if (r.ok) {
        const items = (await r.json()).items as GenerationDto[];
        if (requestId === historyRequest.current) {
          setResults(items.slice(0, 8));
          setSelected([]);
        }
      }
    } catch { /* 历史加载失败不打断创作 */ }
  }, []);

  const applyProject = useCallback((nextProject: ProjectDto, voiceList?: VoiceAssetDto[], keepUrlVoice = false) => {
    const nextText = nextProject.script;
    const nextDirection = nextProject.direction ?? DEFAULT_DIRECTION;
    const nextSegments = parseSegments(nextProject.segmentsJson);
    const urlVoiceId = keepUrlVoice ? new URLSearchParams(window.location.search).get("voiceId") : null;
    const availableVoices = voiceList || voices;
    const requestedVoiceId = urlVoiceId || nextProject.voiceAssetId;
    const targetVoiceId = availableVoices.find((item) => item.id === requestedVoiceId)?.id
      || availableVoices.find((item) => item.id === "system-preset-冰糖")?.id
      || availableVoices[0]?.id || "";

    setSavedAt(null);
    setSaveError("");
    setProject(nextProject);
    setText(nextText);
    setDirection(nextDirection);
    setSegments(nextSegments);
    setSegmentFailures({});
    setBatchProgress("");
    setScriptMode(nextSegments.length ? "segments" : "single");
    setVoiceId(targetVoiceId);
    lastSavedDigest.current = JSON.stringify({
      id: nextProject.id,
      title: nextProject.title,
      script: nextText,
      voiceAssetId: targetVoiceId || null,
      direction: nextDirection,
      segmentsJson: nextSegments.length ? JSON.stringify(nextSegments) : null,
    });
    void loadHistory(nextProject.id);
  }, [loadHistory, voices]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search); const target = params.get("panel") as Panel | null; if (target && panels.some((p) => p.id === target)) setPanel(target);
    setRecentIds(readRecentVoices());
    void checkHealth();
    Promise.all([
      fetch("/api/voices", { cache: "no-store" }).then((r) => r.ok ? r.json() as Promise<VoiceAssetDto[]> : []),
      fetch("/api/projects", { cache: "no-store" }).then((r) => r.ok ? r.json() as Promise<ProjectDto[]> : []),
    ]).then(([voiceList, projectList]) => {
      setVoices(voiceList);
      setProjects(projectList);
      const requestedVoice = params.get("voiceId") || "";
      const firstProject = projectList[0];
      if (firstProject) {
        const chosenVoice = requestedVoice && voiceList.some((v) => v.id === requestedVoice)
          ? requestedVoice
          : firstProject.voiceAssetId && voiceList.some((v) => v.id === firstProject.voiceAssetId)
            ? firstProject.voiceAssetId
            : voiceList.find((v) => v.id === "system-preset-冰糖")?.id || voiceList[0]?.id || "";
        setVoiceId(chosenVoice);
        applyProject({ ...firstProject, voiceAssetId: chosenVoice }, voiceList, Boolean(requestedVoice));
      } else {
        const fallbackVoice = voiceList.find((v) => v.id === requestedVoice)?.id || voiceList.find((v) => v.id === "system-preset-冰糖")?.id || voiceList[0]?.id || "";
        setVoiceId(fallbackVoice);
        void loadHistory();
      }
      if (requestedVoice && !voiceList.some((v) => v.id === requestedVoice)) setMessage("原选音色不存在，已为你切换到默认音色。");
    }).catch(() => {
      void loadVoices();
      void loadHistory();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    if (pcmDoneTimer.current !== null) window.clearTimeout(pcmDoneTimer.current);
  }, []);

  const saveDraft = useCallback(async () => {
    if (!project) return true;
    const payload = {
      id: project.id,
      title: project.title.trim() || "未命名作品",
      script: text,
      voiceAssetId: voiceId || null,
      direction,
      segmentsJson: segments.length ? JSON.stringify(segments) : null,
    };
    const digest = JSON.stringify(payload);
    const save = draftQueue.current.then(async () => {
      if (digest === lastSavedDigest.current) return true;
      try {
        const response = await fetch(`/api/projects/${project.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!response.ok) {
          const error = await response.json().catch(() => null);
          throw new Error(error?.error || "无法保存草稿");
        }
        lastSavedDigest.current = digest;
        setSaveError("");
        setSavedAt(Date.now());
        setProjects((list) => list.map((item) => item.id === project.id ? { ...item, ...payload, updatedAt: Date.now() } : item));
        return true;
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : "无法保存草稿");
        return false;
      }
    });
    draftQueue.current = save.then(() => undefined);
    return save;
  }, [project, text, voiceId, direction, segments]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!projectTransition.current) void saveDraft();
    }, 700);
    return () => clearTimeout(timer);
  }, [saveDraft]);

  async function changeProject(action: () => void | Promise<void>) {
    if (projectTransition.current || busy || batchRunning || generatingSegmentId || mergingSegments) return;
    projectTransition.current = true;
    setChangingProject(true);
    try {
      if (await saveDraft()) await action();
    } finally {
      projectTransition.current = false;
      setChangingProject(false);
    }
  }

  async function createProject() {
    const title = `新作品 ${projects.length + 1}`;
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, script: "", voiceAssetId: voiceId || null, direction }),
      });
      if (!response.ok) { setMessage("新建项目失败，请稍后重试。"); return; }
      const created = await response.json() as ProjectDto;
      setProjects((list) => [created, ...list]);
      applyProject(created, voices, false);
      setScriptMode("single");
      setMessage(`已新建项目“${created.title}”。`);
    } catch {
      setMessage("网络异常，新建项目失败。");
    }
  }

  function switchProject(projectId: string) {
    const target = projects.find((item) => item.id === projectId);
    if (!target || target.id === project?.id) return;
    void changeProject(() => {
      applyProject(target, voices, false);
      setMessage("已切换到项目“" + target.title + "”。");
    });
  }

  async function confirmDeleteProject() {
    setDeletingProject(false);
    if (!project || projects.length <= 1) return;
    try {
      const response = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        setMessage(body.error || "删除项目失败");
        return;
      }
      const remaining = projects.filter((item) => item.id !== project.id);
      setProjects(remaining);
      if (remaining[0]) applyProject(remaining[0], voices, false);
      setMessage("项目已删除，已生成历史记录不受影响。");
    } catch {
      setMessage("网络异常，删除项目失败。");
    }
  }

  const filteredVoices = useMemo(() => voices.filter((v) => (!query || `${v.name}${v.description}${v.tags.join("")}`.toLowerCase().includes(query.toLowerCase())) && (!origin || (origin === "recent" ? recentIds.includes(v.id) : v.origin === origin)) && (!gender || v.gender === gender) && (!language || v.language === language)), [voices, query, origin, gender, language, recentIds]);
  const hasVoiceFilter = Boolean(query || origin || language || gender);

  function chooseVoice(id: string, announce = true) {
    setVoiceId(id);
    setPanel("synthesis");
    if (announce) setMessage("音色已就位，现在可以开始合成。");
    recordRecentVoice(id);
    window.history.replaceState(null, "", `/?panel=synthesis&voiceId=${encodeURIComponent(id)}`);
  }
  function insertTag(tag: string) { const node = textArea.current; const token = `[${tag}]`; const start = node?.selectionStart ?? text.length; const end = node?.selectionEnd ?? text.length; setText(text.slice(0, start) + token + text.slice(end)); requestAnimationFrame(() => { node?.focus(); node?.setSelectionRange(start + token.length, start + token.length); }); }
  function clearInlineTags() {
    const cleaned = text.replace(/\[[^\]]+\]/g, "").replace(/^\(唱歌\)/, "").trim();
    if (cleaned === text.trim()) { setMessage("文本中没有可清除的内联标签。"); return; }
    setText(cleaned);
    setMessage("已清除文本中的所有内联标签。");
  }

  async function generate(streaming: boolean, autoPlay = false, override?: { voiceAssetId?: string; text?: string; direction?: string }) {
    const activeText = (override?.text ?? text).trim();
    if (busy || projectTransition.current || batchRunning || generatingSegmentId || mergingSegments || !selectedVoice || !activeText) return;
    const activeVoice = (override?.voiceAssetId && voices.find((v) => v.id === override.voiceAssetId)) || selectedVoice;
    recordRecentVoice(activeVoice.id);
    if (pcmDoneTimer.current !== null) { window.clearTimeout(pcmDoneTimer.current); pcmDoneTimer.current = null; }
    setBusy(true); if (streaming || autoPlay) setInstantActive(true); setMessage(streaming ? "正在建立低延迟音频流…" : autoPlay ? "正在生成完整试听…" : "正在合成这段声音…");
    try {
      if (streaming || autoPlay) await stopActiveAudio();
      const body = { projectId: project?.id, voiceAssetId: activeVoice.id, text: override?.text ?? text, direction: override?.direction ?? direction, format: streaming ? "pcm16" : autoPlay ? "wav" : format };
      const controller = streaming || autoPlay ? new AbortController() : null; previewAbort.current = controller;
      const response = await fetch(streaming ? "/api/generations/stream" : "/api/generations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: controller?.signal });
      if (!response.ok || !streaming) {
        const value = await response.json();
        if (!response.ok) throw new Error(value.error || "生成失败");
        setResults((items) => [value, ...items]);
        setSelected((ids) => [value.id, ...ids].slice(0, 2));
        if (autoPlay && value.audioUrl) {
          const player = new Audio(value.audioUrl);
          previewAudio.current = player;
          player.onended = () => setInstantActive(false);
          player.onpause = () => setInstantActive(false);
          await playExclusiveAudio(player);
        } else {
          setInstantActive(false);
        }
        setMessage(autoPlay ? "试听已生成并播放，同时保存到最近版本。" : "作品已生成并保存。");
        return;
      }
      if (!response.body) throw new Error("浏览器没有收到音频流");
      playback.current.nextTime = 0; playback.current.carryByte = null;
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = "";
      await claimExclusiveAudio(async () => {
        if (pcmDoneTimer.current !== null) { window.clearTimeout(pcmDoneTimer.current); pcmDoneTimer.current = null; }
        controller?.abort();
        await stopPcmPlayback(playback.current);
        setInstantActive(false);
      });
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line) continue;
          const event = JSON.parse(line) as StreamEvent;
          if (event.type === "audio") playPcm16Chunk(event.data, playback.current);
          if (event.type === "done") {
            setResults((items) => [event.generation, ...items]);
            setSelected((ids) => [event.generation.id, ...ids].slice(0, 2));
            setMessage("试听完成，WAV 已保存。");
          }
          if (event.type === "error") throw new Error(event.message);
        }
        if (done) break;
      }
      const remainingMs = remainingPcmPlaybackMs(playback.current);
      if (remainingMs > 0) {
        pcmDoneTimer.current = window.setTimeout(() => {
          pcmDoneTimer.current = null;
          void stopPcmPlayback(playback.current);
          setInstantActive(false);
        }, remainingMs + 60);
      } else {
        await stopPcmPlayback(playback.current);
        setInstantActive(false);
      }
    } catch (error) {
      if (pcmDoneTimer.current !== null) { window.clearTimeout(pcmDoneTimer.current); pcmDoneTimer.current = null; }
      await stopPcmPlayback(playback.current);
      setInstantActive(false);
      if (!(error instanceof DOMException && error.name === "AbortError")) setMessage(error instanceof Error ? error.message : "生成失败");
      await loadHistory(project?.id);
    } finally {
      setBusy(false);
      previewAbort.current = null;
    }
  }

  async function generateSingleSegment(segment: ScriptSegment): Promise<GenerationDto | null> {
    if (!segment.text.trim()) return null;
    setGeneratingSegmentId(segment.id);
    setSegmentFailures((current) => ({ ...current, [segment.id]: "" }));
    setMessage("正在生成分段音频…");
    try {
      if (!voices.some((voice) => voice.id === segment.voiceAssetId)) throw new Error("请为本段选择可用的音色。");
      const response = await fetch("/api/generations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: project?.id,
          voiceAssetId: segment.voiceAssetId,
          text: segment.text,
          direction: segment.direction,
          format: "wav",
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "分段生成失败");
      const created = body as GenerationDto;
      setSegments((current) => current.map((item) => item.id === segment.id ? { ...item, generationId: created.id, audioUrl: created.audioUrl } : item));
      setResults((items) => [created, ...items]);
      setMessage("分段音频已生成，可继续试听或拼接。");
      return created;
    } catch (error) {
      const message = error instanceof Error ? error.message : "分段生成失败";
      setSegmentFailures((current) => ({ ...current, [segment.id]: message }));
      setMessage(message);
      return null;
    } finally {
      setGeneratingSegmentId(null);
    }
  }

  async function generateAllPendingSegments(failedOnly = false) {
    if (batchRunning || generatingSegmentId || mergingSegments || busy || projectTransition.current) return;
    const pending = segments.filter((seg) => seg.text.trim() &&
      (failedOnly ? segmentFailures[seg.id] : !(seg.generationId && seg.audioUrl)));
    if (!pending.length) return;
    stopBatch.current = false;
    setBatchRunning(true);
    let succeeded = 0;
    let processed = 0;
    try {
      for (const seg of pending) {
        if (stopBatch.current) break;
        setBatchProgress("正在处理 " + (processed + 1) + " / " + pending.length + " · 脚本第 " + (segments.indexOf(seg) + 1) + " 段");
        const result = await generateSingleSegment(seg);
        if (result) succeeded += 1;
        processed += 1;
      }
      const summary = "成功 " + succeeded + " 段，失败 " + (processed - succeeded) + " 段，未处理 " + (pending.length - processed) + " 段。";
      setBatchProgress(summary);
      setMessage(summary);
    } finally {
      setBatchRunning(false);
    }
  }

  async function mergeAllSegments(format: "wav" | "mp3" | "srt") {
    if (segments.length < 2 || segments.length > 100 || mergingSegments ||
        segments.some((seg) => !seg.generationId || !seg.audioUrl)) return;
    setMergingSegments(true);
    setMessage("正在准备导出…");
    try {
      const response = await fetch("/api/generations/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: project?.id,
          title: project?.title,
          format,
          segments: segments.map((seg) => ({ generationId: seg.generationId, pauseMs: seg.pauseMs, text: seg.text })),
        }),
      });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error || "导出失败");
      }
      if (format === "srt") {
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement("a");
        link.href = url;
        link.download = (project?.title?.replace(/[<>:"/\\|?*]/g, "_") || "声屿字幕") + ".srt";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setMessage("SRT 字幕已导出。");
        return;
      }
      const merged = await response.json() as GenerationDto;
      setResults((items) => [merged, ...items]);
      setSelected((ids) => [merged.id, ...ids].slice(0, 2));
      if (merged.audioUrl) {
        const link = document.createElement("a");
        link.href = merged.audioUrl + "?download=1";
        link.download = "";
        link.click();
      }
      setMessage("已拼接 " + segments.length + " 段音频并保存为 " + format.toUpperCase() + "。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "导出失败");
    } finally {
      setMergingSegments(false);
    }
  }

  async function stopInstantPreview() {
    if (pcmDoneTimer.current !== null) { window.clearTimeout(pcmDoneTimer.current); pcmDoneTimer.current = null; }
    previewAbort.current?.abort();
    previewAudio.current?.pause();
    previewAudio.current = null;
    await stopPcmPlayback(playback.current);
    setInstantActive(false);
    setBusy(false);
    setMessage("即时试听已关闭。");
  }
  function retry(result: GenerationDto) {
    const override: { voiceAssetId?: string; text?: string; direction?: string } = { text: result.input.text };
    if (result.voiceSnapshot?.id) override.voiceAssetId = result.voiceSnapshot.id;
    if ("direction" in result.input) override.direction = result.input.direction;
    void generate(false, false, override);
  }
  function copyConfig(result: GenerationDto) {
    if (result.voiceSnapshot?.id && result.voiceSnapshot.id !== "merged") chooseVoice(result.voiceSnapshot.id, false);
    if (result.input.text) setText(result.input.text);
    if ("direction" in result.input) setDirection(result.input.direction);
    setScriptMode("single");
    setMessage("已恢复该版本的音色、导演指令与播报文本。");
  }
  function showDesignFeedback(feedback: SaveFeedback) {
    setDesignFeedback(feedback);
    window.setTimeout(() => setDesignFeedback((current) => current?.text === feedback.text ? null : current), 3200);
  }
  async function saveDesign() {
    if (designSaveGuard.current || designSaving || designLocked) return;
    if (!composedPrompt.trim()) { showDesignFeedback({ tone: "warning", text: "请先填写完整的音色描述。" }); return; }
    designSaveGuard.current = true;
    setDesignSaving(true);
    try {
      const response = await fetch("/api/voices/design", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: design.role || "未命名音色", description: composedPrompt, recipe: design }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        showDesignFeedback({ tone: "warning", text: body.error || "设计音色保存失败，请检查后重试。" });
        return;
      }
      setDesignLocked(true);
      window.setTimeout(() => setDesignLocked(false), 1000);
      showDesignFeedback({ tone: "success", text: "设计音色已成功保存到音色库。" });
      await loadVoices(body.id); setVoiceId(body.id);
    } finally {
      designSaveGuard.current = false;
      setDesignSaving(false);
    }
  }

  const completed = results.filter((r) => r.status === "completed" && r.audioUrl); const comparison = selected.map((id) => completed.find((r) => r.id === id)).filter(Boolean) as GenerationDto[];
  const savedAtLabel = savedAt ? `草稿已保存 ${new Date(savedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}` : "草稿会自动保存";
  const hasText = Boolean(text.trim());
  const designInvalid = !composedPrompt.trim() || /混响|回声|EQ|压缩/i.test(composedPrompt);
  const anySegmentBusy = Boolean(generatingSegmentId) || batchRunning || mergingSegments;

  return <div className="studio-page">
    <header className="page-header">
      <div className="project-header-block">
        <div className="project-bar">
          <span className="eyebrow">MiMo-V2.5-TTS 声音工作室</span>
          {projects.length > 0 && (
            <div className="project-controls">
              <select
                aria-label="切换项目"
                className="project-switcher"
                value={project?.id || ""}
                disabled={changingProject || busy || anySegmentBusy}
                onChange={(e) => switchProject(e.target.value)}
              >
                {projects.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
              <button type="button" className="project-icon-btn" disabled={changingProject || busy || anySegmentBusy} onClick={() => void changeProject(createProject)} title="新建项目" aria-label="新建项目"><FolderPlus size={15} /><span>新建</span></button>
              <button type="button" className="project-icon-btn danger" disabled={projects.length <= 1 || changingProject || busy || anySegmentBusy} onClick={() => setDeletingProject(true)} title={projects.length <= 1 ? "至少保留一个项目" : "删除当前项目"} aria-label="删除当前项目"><Trash2 size={15} /></button>
            </div>
          )}
        </div>
        <input className="project-title" disabled={changingProject} aria-label="项目名称" value={project?.title ?? "正在建立项目"} maxLength={120} onChange={(e) => project && setProject({ ...project, title: e.target.value })} />
        {saveError && <p className="status-message" role="alert">{saveError} <button type="button" className="button ghost" disabled={changingProject} onClick={() => void saveDraft()}>重试保存</button></p>}
      </div>
      {health && !health.configured ? <div className="connection-key-actions">
        <Link href="/settings" className="health-pill offline" title="前往设置配置 MiMo API Key"><Activity size={15} />等待 API Key</Link>
        <MimoConsoleLink />
      </div> : <button type="button" className={`health-pill ${health?.reachable ? "online" : "offline"}`} onClick={() => void checkHealth()} disabled={checkingHealth} title={`${health?.message || "点击重新检查 MiMo 连接状态"}（点击刷新）`}><Activity size={15} className={checkingHealth ? "spin" : ""} />{checkingHealth ? "检查连接…" : health?.reachable ? "API 已连接" : health?.configured ? "连接异常" : "等待 API Key"}</button>}
    </header>
    <div className="workflow-tabs" inert={changingProject} role="tablist" aria-label="创作模式">{panels.map(({ id, label, hint, icon: Icon }) => <button key={id} id={`studio-tab-${id}`} className={panel === id ? "active" : ""} onClick={() => setPanel(id)} role="tab" aria-selected={panel === id} aria-controls={`studio-panel-${id}`}><Icon size={18} /><span><strong>{label}</strong><small>{hint}</small></span></button>)}</div>

    {panel === "synthesis" && <div className="studio-grid synthesis-workbench" inert={changingProject} role="tabpanel" id="studio-panel-synthesis" aria-labelledby="studio-tab-synthesis"><section className="script-panel">
      <div className="panel-title">
        <div>
          <span className="eyebrow">合成音频</span>
          <h2>{scriptMode === "single" ? "选择音色并合成音频" : "多段 / 多角色脚本配音"}</h2>
        </div>
        <div className="panel-title-right">
          <div className="segmented script-mode-switch" role="group" aria-label="脚本模式">
            <button type="button" className={scriptMode === "single" ? "active" : ""} onClick={() => setScriptMode("single")}>单段文本</button>
            <button type="button" className={scriptMode === "segments" ? "active" : ""} onClick={() => setScriptMode("segments")}><Layers size={13} />多段脚本{segments.length ? ` (${segments.length})` : ""}</button>
          </div>
          {scriptMode === "single" && <span className={`counter${text.length > 15000 ? " warn" : ""}`}>{text.length} / 16000 字</span>}
        </div>
      </div>

      {scriptMode === "single" ? (
        <>
          <div className="voice-browser"><div className="voice-browser-tools"><label className="search-box"><Search size={15} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索音色、场景或风格" /></label><select aria-label="按来源筛选音色" value={origin} onChange={(e) => setOrigin(e.target.value)}><option value="">全部来源</option><option value="official">官方预置</option><option value="builtin">内置设计</option><option value="user">我的音色</option><option value="recent">最近使用</option></select><select aria-label="按语言筛选音色" value={language} onChange={(e) => setLanguage(e.target.value)}><option value="">全部语言</option><option value="zh">中文</option><option value="en">English</option></select><select aria-label="按声线筛选音色" value={gender} onChange={(e) => setGender(e.target.value)}><option value="">全部声线</option><option value="female">女声</option><option value="male">男声</option><option value="neutral">中性</option></select></div>
            <div className="voice-pick-list">{filteredVoices.map((v) => <button key={v.id} className={`${voiceId === v.id ? "voice-pick selected" : "voice-pick"} tone-${v.kind === "clone" ? "clone" : v.origin}`} onClick={() => chooseVoice(v.id, false)}><i>{v.name.slice(0, 1)}</i><span><strong>{v.name}</strong><small>{kindLabel(v)} · {v.tags.slice(0, 2).join(" / ") || "自定义"}</small></span>{voiceId === v.id && <Check size={15} />}</button>)}{!filteredVoices.length && <div className="voice-pick-empty-row"><p className="voice-pick-empty">没有匹配的音色，换个关键词或筛选条件试试。</p>{hasVoiceFilter && <button type="button" className="voice-filter-reset" onClick={() => { setQuery(""); setOrigin(""); setLanguage(""); setGender(""); }}>重置筛选</button>}</div>}</div></div>
          {selectedVoice && <div className={`selected-voice-card tone-${selectedVoice.kind === "clone" ? "clone" : selectedVoice.origin}`}><div className="voice-orbit"><span>{selectedVoice.name.slice(0, 1)}</span></div><div><small>{kindLabel(selectedVoice)}</small><h3>{selectedVoice.name}</h3><p>{selectedVoice.description}</p><div className="capability-row"><span>{selectedVoice.capabilities.streaming ? "低延迟试听" : "完整生成试听"}</span><span>导演指令</span><span>细粒度标签</span>{selectedVoice.capabilities.singing && <span>唱歌</span>}</div></div><VoicePreviewButton key={selectedVoice.id} voiceId={selectedVoice.id} initialUrl={selectedVoice.previewAudioUrl} /></div>}
          <label className="direction-field">
            <span className="field-head-row">
              <span>导演指令</span>
              <span className="director-presets" role="group" aria-label="常用导演指令模板">
                {directorPresets.map((preset) => (
                  <button key={preset.label} type="button" onClick={() => setDirection(preset.value)} title={preset.value}>{preset.label}</button>
                ))}
              </span>
            </span>
            <textarea value={direction} maxLength={4000} onChange={(e) => setDirection(e.target.value)} placeholder="描述语速、情绪、语气和使用场景" />
          </label>
          <label className="script-field">播报文本<textarea ref={textArea} value={text} maxLength={16000} onChange={(e) => setText(e.target.value)} onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !busy && selectedVoice && hasText) { event.preventDefault(); void generate(false); } }} placeholder="输入想让声音说出的内容，Ctrl+Enter 快速生成" /></label>
          <div className="tag-tray"><div><span>细粒度标签</span><small>点击插入光标位置 · Ctrl+Enter 快速生成</small></div><div className="tags">{audioTags.map((tag) => <button key={tag} type="button" onClick={() => insertTag(tag)}>[{tag}]</button>)}{selectedVoice?.capabilities.singing && <button type="button" className="sing-tag" onClick={() => setText((v) => v.startsWith("(唱歌)") ? v : `(唱歌)${v}`)}><Music2 size={13} />唱歌</button>}<button type="button" className="clear-tags-btn" onClick={clearInlineTags} title="一键移除所有 [标签] 与 (唱歌)"><Eraser size={13} />清除标签</button></div></div>
        </>
      ) : (
        <ScriptSegmentsEditor
          key={project?.id}
          segments={segments}
          onChange={(next) => {
            setSegmentFailures((current) => Object.fromEntries(next.flatMap((segment) => {
              const previous = segments.find((item) => item.id === segment.id);
              return current[segment.id] && previous?.text === segment.text &&
                previous?.direction === segment.direction && previous?.voiceAssetId === segment.voiceAssetId
                ? [[segment.id, current[segment.id]]] : [];
            })));
            setSegments(next);
          }}
          voices={voices}
          defaultVoiceId={voiceId}
          defaultDirection={direction}
          sourceScript={text}
          defaultPauseMs={defaultPauseMs}
          onDefaultPauseChange={setDefaultPauseMs}
          generatingId={generatingSegmentId}
          batchRunning={batchRunning}
          merging={mergingSegments}
          onGenerateSegment={async (seg) => { await generateSingleSegment(seg); }}
          onGenerateAll={() => generateAllPendingSegments()}
          onRetryFailed={() => generateAllPendingSegments(true)}
          onStopBatch={() => { stopBatch.current = true; setBatchProgress("当前段结束后停止。"); }}
          failures={segmentFailures}
          batchProgress={batchProgress}
          locked={busy || changingProject}
          onMergeAll={mergeAllSegments}
        />
      )}
    </section><aside className="result-panel"><div className="result-hero"><span className="live-label">{busy || anySegmentBusy ? "声音正在抵达" : instantActive ? "正在播放试听" : "试听声场"}</span><WaveRibbon active={busy || instantActive || anySegmentBusy} /><p>{scriptMode === "segments" ? `当前项目：${project?.title || "未命名"} · ${segments.length} 段脚本` : selectedVoice ? `当前：${selectedVoice.name}` : "请先选择音色"}</p></div><div className="generate-controls"><label>导出格式<select value={format} onChange={(e) => setFormat(e.target.value as "wav" | "mp3")}><option value="wav">WAV · 无损</option><option value="mp3">MP3 · 轻量</option></select></label><div><button className="button ghost" disabled={busy || !selectedVoice || !hasText} onClick={() => generate(Boolean(selectedVoice?.capabilities.streaming), !selectedVoice?.capabilities.streaming)}><Play size={17} />即时试听</button>{instantActive && <button className="preview-close standalone" onClick={stopInstantPreview} aria-label="关闭即时试听" title="关闭即时试听"><X size={17} /></button>}<button className="button primary" title="快捷键 Ctrl+Enter" disabled={busy || !selectedVoice || !hasText} onClick={() => generate(false)}>{busy ? <LoaderCircle className="spin" size={18} /> : <Sparkles size={18} />}生成文件</button></div></div><p className="status-message" role="status" aria-live="polite"><Save size={14} />{message || savedAtLabel}</p><div className="version-header"><h3>最近版本</h3><span>当前项目 · 选 2 个 A/B 对比</span></div><div className="version-list">{results.slice(0, 5).map((result, index) => result.status === "completed" && result.audioUrl
      ? <article key={result.id} className={selected.includes(result.id) ? "version-card selected" : "version-card"}><button className="compare-check" aria-pressed={selected.includes(result.id)} aria-label={`选择 ${result.voiceSnapshot?.name || `版本 ${index + 1}`} 参与 A/B 对比`} onClick={() => setSelected((ids) => ids.includes(result.id) ? ids.filter((id) => id !== result.id) : [result.id, ...ids].slice(0, 2))}>{selected.includes(result.id) && <Check size={13} />}</button><div className="version-copy"><span>{result.voiceSnapshot?.name || `版本 ${index + 1}`}</span><small>{new Date(result.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</small></div><AudioPlayer compact src={result.audioUrl} label={result.voiceSnapshot?.name || `版本 ${index + 1}`} /><div className="version-actions"><button onClick={() => retry(result)} title="用相同音色与文本再生成一次"><RotateCcw size={14} />重新生成</button><button onClick={() => copyConfig(result)}><Copy size={14} />复制配置</button><a href={`${result.audioUrl}?download=1`} download><ArrowDownToLine size={14} />下载</a></div></article>
      : <article key={result.id} className="version-card failed"><div className="version-copy"><span>{result.voiceSnapshot?.name || `版本 ${index + 1}`}</span><small>{new Date(result.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</small></div><p className="version-error" role="alert">{result.error || "生成失败"}</p><div className="version-actions"><button onClick={() => retry(result)}><RotateCcw size={14} />重试这次生成</button></div></article>)}</div>{!results.length && <div className="empty-result"><Mic2 size={24} /><strong>这里还很安静</strong><span>完成第一次生成后，当前项目的版本会出现在这里。</span></div>}</aside></div>}

    {panel === "design" && <section className="creation-stage" role="tabpanel" id="studio-panel-design" aria-labelledby="studio-tab-design"><div className="creation-lead"><WandSparkles /><span className="eyebrow">设计音色</span><h2>描述你需要的声音</h2><p>描述声音本身，不要把混响、EQ 或压缩当成音色。</p></div><div className="design-builder large"><div className="field-grid three">{Object.entries({ age: "年龄", gender: "性别", texture: "声音质感", emotion: "气质", pace: "节奏", role: "角色" }).map(([key, label]) => <label key={key}>{label}<input value={design[key as keyof typeof design]} onChange={(e) => { setDesign((v) => ({ ...v, [key]: e.target.value })); setDesignPrompt(""); }} /></label>)}</div><label>最终音色描述<textarea className="prompt-area" value={composedPrompt} onChange={(e) => setDesignPrompt(e.target.value)} /></label>{/混响|回声|EQ|压缩/i.test(composedPrompt) && <p className="warning">请删除后期效果词，只保留声线、年龄、气质与节奏。</p>}<div className="design-footer"><p>保存的是音色配方，不是永久 Voice ID；即时试听每次都按当前描述重新生成。</p><div className="form-actions"><InlineAudioPreview cacheKey={composedPrompt} disabled={designInvalid} request={(signal) => fetch("/api/voices/design/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description: composedPrompt }), signal })} /><button className="button primary" disabled={designSaving || designLocked || designInvalid} onClick={saveDesign}><Save size={16} />{designSaving ? "正在保存" : designLocked ? "保存成功" : "保存到音色库"}</button></div></div></div></section>}
    {panel === "clone" && <section className="creation-stage" role="tabpanel" id="studio-panel-clone" aria-labelledby="studio-tab-clone"><div className="creation-lead clone"><Headphones /><span className="eyebrow">克隆音色</span><h2>从授权样本创建音色</h2><p>上传或录制 MP3 / WAV，平台会裁剪首尾静音并在本机保存。</p></div><ClonePanel onCreated={(id) => loadVoices(id)} /></section>}
    {designFeedback && <div className={`feedback-toast ${designFeedback.tone}`} role="status" aria-live="polite">{designFeedback.text}</div>}
    {comparison.length === 2 && <section className="compare-dock" aria-label="A/B 对比"><div><span className="eyebrow">A / B 对比</span><strong>让耳朵做最后的决定</strong></div>{comparison.map((item, index) => <div key={item.id} className="compare-slot"><b>{index ? "B" : "A"}</b>{item.audioUrl && <AudioPlayer compact src={item.audioUrl} label={index ? "B 版本" : "A 版本"} />}</div>)}<button className="compare-close" onClick={() => setSelected([])} aria-label="关闭 A/B 对比" title="关闭对比"><X size={16} /></button></section>}
    <ConfirmDialog open={deletingProject} danger title={`删除项目“${project?.title || ""}”？`} description="项目的草稿文本与分段编排会被移除，但已经生成的音频和历史记录会完整保留。" confirmText="删除项目" onConfirm={() => void confirmDeleteProject()} onCancel={() => setDeletingProject(false)} />
  </div>;
}
