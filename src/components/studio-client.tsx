"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowDownToLine,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  Eraser,
  FolderPlus,
  GitCompareArrows,
  Headphones,
  Info,
  Layers,
  LoaderCircle,
  Mic2,
  Music2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  WandSparkles,
  Waves,
  X,
} from "lucide-react";
import { useAudioDock } from "@/components/audio-dock-provider";
import { useAudioCompletion } from "@/components/audio-completion-provider";
import { ClonePanel } from "@/components/clone-panel";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { GenerationDetailDrawer } from "@/components/generation-detail-drawer";
import { InlineAudioPreview } from "@/components/inline-audio-preview";
import { MimoConsoleLink } from "@/components/mimo-console-link";
import { RoleCastPanel, ScriptSegmentsEditor } from "@/components/script-segments";
import { splitLongTextIntoChunks } from "@/lib/script-dialogue";
import { VoicePreviewButton } from "@/components/voice-preview-button";
import { WaveRibbon } from "@/components/wave-ribbon";
import {
  claimExclusiveAudio,
  playPcm16Chunk,
  remainingPcmPlaybackMs,
  stopActiveAudio,
  stopPcmPlayback,
  type PcmPlaybackState,
} from "@/lib/browser-audio";
import type { GenerationDto, ProjectDto, ScriptSegment, StreamEvent, VoiceAssetDto } from "@/lib/types";

type Panel = "synthesis" | "design" | "clone";
type ScriptMode = "single" | "segments";
type MobileDrawer = "none" | "config" | "versions";
type SaveFeedback = { tone: "success" | "warning"; text: string };

const RECENT_VOICES_KEY = "shengyu-recent-voices";
const PROJECT_SCRIPT_MODE_KEY = "shengyu-project-script-mode";
const DEFAULT_DIRECTION = "温暖、松弛，像在傍晚的电台里与一位老朋友说话；语速稍慢，句尾自然收住。";

const panels: Array<{ id: Panel; label: string; hint: string; icon: typeof Mic2 }> = [
  { id: "synthesis", label: "合成音频", hint: "使用任意已有音色", icon: Waves },
  { id: "design", label: "设计音色", hint: "用描述创造声音", icon: WandSparkles },
  { id: "clone", label: "克隆音色", hint: "使用授权声音样本", icon: Headphones },
];

const quickTags = ["温柔", "轻笑", "停顿片刻", "气声", "深呼吸", "叹气", "小声", "语速加快"];
const allAudioTags = ["开心", "悲伤", "愤怒", "温柔", "紧张", "轻笑", "大笑", "抽泣", "深呼吸", "叹气", "小声", "提高音量", "语速加快", "停顿片刻", "气声", "沙哑"];
const designTagPresets = ["温柔", "叙事", "沉稳", "活泼", "治愈", "清甜", "电台", "有声书", "短视频", "科普", "广告", "磁性"];

const scriptStarters: Array<{ label: string; text: string }> = [
  { label: "电台开场", text: "傍晚的海风从窗外吹进来，带着一点潮湿的咸味。[停顿片刻] 街角的灯一盏盏亮起，今天的故事，就从这座慢慢安静下来的小岛开始。" },
  { label: "产品介绍", text: "你好，欢迎来到声屿。[轻笑] 在这里，你只需要写下一段文字，就能让声音拥有真实的呼吸感、停顿与情绪温度。" },
  { label: "知识科普", text: "你有没有想过，为什么同样一句话，换一种停顿和语调，听起来就像完全不同的故事？[停顿片刻] 答案藏在声音的韵律里。" },
];

const directorPresets: Array<{ label: string; value: string }> = [
  { label: "深夜电台", value: "温暖、松弛，像在傍晚的电台里与一位老朋友说话；语速稍慢，句尾自然收住。" },
  { label: "活力短视频", value: "节奏明快、有感染力，吐字清晰干脆，开头略微上扬吸引注意力。" },
  { label: "纪录片旁白", value: "沉稳克制、留白充分，语气客观可信，像在娓娓道来一段真实故事。" },
  { label: "温柔有声书", value: "柔和亲切，情绪随文本自然起伏，在句号和转折处轻微停顿。" },
  { label: "冷静科普", value: "理性清晰、逻辑感强，重音落在关键概念上，语速均匀稳定。" },
  { label: "轻松对话", value: "像朋友面对面聊天一样自然随性，带一点轻快笑意和口语节奏。" },
];

function kindLabel(voice: VoiceAssetDto) {
  return voice.kind === "preset" ? "官方预置" : voice.origin === "builtin" ? "内置设计" : voice.kind === "clone" ? "克隆音色" : "我的设计";
}

function voiceToneClass(voice: VoiceAssetDto) {
  return `tone-${voice.kind === "clone" ? "clone" : voice.origin}`;
}

function readProjectScriptMode(projectId: string): ScriptMode | null {
  try {
    const raw = JSON.parse(localStorage.getItem(PROJECT_SCRIPT_MODE_KEY) || "{}");
    const val = raw && typeof raw === "object" ? raw[projectId] : null;
    return val === "single" || val === "segments" ? val : null;
  } catch {
    return null;
  }
}

function writeProjectScriptMode(projectId: string, mode: ScriptMode) {
  try {
    const raw = JSON.parse(localStorage.getItem(PROJECT_SCRIPT_MODE_KEY) || "{}");
    const map = raw && typeof raw === "object" ? { ...raw, [projectId]: mode } : { [projectId]: mode };
    localStorage.setItem(PROJECT_SCRIPT_MODE_KEY, JSON.stringify(map));
  } catch { /* ignore */ }
}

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
  const dock = useAudioDock();
  const notifyAudioComplete = useAudioCompletion();
  const [panel, setPanel] = useState<Panel>("synthesis");

  useEffect(() => {
    dock.setDockVisible(panel === "synthesis");
    return () => dock.setDockVisible(false);
  }, [dock, panel]);
  const [scriptMode, setScriptMode] = useState<ScriptMode>("single");
  const [mobileDrawer, setMobileDrawer] = useState<MobileDrawer>("none");
  const [showAllTags, setShowAllTags] = useState(false);
  const [visibleQuickCount, setVisibleQuickCount] = useState(4);
  const tagRowRef = useRef<HTMLDivElement>(null);
  const [voicePickerOpen, setVoicePickerOpen] = useState(false);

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
  const segmentAbort = useRef<AbortController | null>(null);
  const [mergingSegments, setMergingSegments] = useState(false);
  const [totalResults, setTotalResults] = useState(0);
  const [visibleVersionCount, setVisibleVersionCount] = useState(20);

  const [query, setQuery] = useState("");
  const [origin, setOrigin] = useState("");
  const [gender, setGender] = useState("");
  const [language, setLanguage] = useState("");
  const [recentIds, setRecentIds] = useState<string[]>([]);

  const [design, setDesign] = useState({
    age: "二十多岁",
    gender: "女性",
    texture: "清澈、带一点空气感",
    emotion: "亲切而笃定",
    pace: "舒缓自然",
    role: "深夜电台主播",
  });
  const [designPrompt, setDesignPrompt] = useState("");
  const [designTags, setDesignTags] = useState<string[]>(["温柔", "叙事"]);
  const [designTagInput, setDesignTagInput] = useState("");
  const [format, setFormat] = useState<"wav" | "mp3">("wav");
  const [autoPlayOnGenerate, setAutoPlayOnGenerate] = useState(true);

  useEffect(() => {
    const applyPrefs = (detail?: { defaultFormat?: "wav" | "mp3"; defaultPauseMs?: number; autoPlayOnGenerate?: boolean }) => {
      if (!detail) return;
      if (detail.defaultFormat === "wav" || detail.defaultFormat === "mp3") setFormat(detail.defaultFormat);
      if (typeof detail.defaultPauseMs === "number") setDefaultPauseMs(detail.defaultPauseMs);
      if (typeof detail.autoPlayOnGenerate === "boolean") setAutoPlayOnGenerate(detail.autoPlayOnGenerate);
    };
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => applyPrefs(body?.settings))
      .catch(() => undefined);
    const onSettings = (event: Event) => applyPrefs((event as CustomEvent).detail);
    window.addEventListener("shengyu:settings", onSettings);
    return () => window.removeEventListener("shengyu:settings", onSettings);
  }, []);
  const [results, setResults] = useState<GenerationDto[]>([]);
  const [detailVersion, setDetailVersion] = useState<GenerationDto | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [instantActive, setInstantActive] = useState(false);
  const [message, setMessage] = useState("");
  const [health, setHealth] = useState<{ configured: boolean; reachable: boolean; message: string } | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [designSaving, setDesignSaving] = useState(false);
  const [designLocked, setDesignLocked] = useState(false);
  const [designFeedback, setDesignFeedback] = useState<SaveFeedback | null>(null);

  const textArea = useRef<HTMLTextAreaElement>(null);
  const playback = useRef<PcmPlaybackState>({ nextTime: 0, carryByte: null });
  const previewAbort = useRef<AbortController | null>(null);
  const previewAudio = useRef<HTMLAudioElement | null>(null);
  const pcmDoneTimer = useRef<number | null>(null);
  const lastSavedDigest = useRef("");
  const draftQueue = useRef(Promise.resolve());
  const projectTransition = useRef(false);
  const [changingProject, setChangingProject] = useState(false);
  const [saveError, setSaveError] = useState("");
  const historyRequest = useRef(0);
  const designSaveGuard = useRef(false);

  const selectedVoice = voices.find((item) => item.id === voiceId) || null;
  const composedPrompt = useMemo(
    () => designPrompt || `${design.age}的${design.gender}声音，${design.texture}；说话${design.emotion}，节奏${design.pace}，像一位${design.role}。`,
    [design, designPrompt],
  );

  const recordRecentVoice = useCallback((id: string) => {
    const next = [id, ...readRecentVoices().filter((v) => v !== id)].slice(0, 8);
    try { localStorage.setItem(RECENT_VOICES_KEY, JSON.stringify(next)); } catch { /* ignore */ }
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
      const response = await fetch("/api/voices", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json() as VoiceAssetDto[];
      setVoices(data);
      const requested = preferId || new URLSearchParams(window.location.search).get("voiceId") || "";
      const next = data.find((v) => v.id === requested)?.id || data.find((v) => v.id === "system-preset-冰糖")?.id || data[0]?.id || "";
      setVoiceId((current) => {
        if (preferId && data.some((v) => v.id === preferId)) return preferId;
        return current && data.some((v) => v.id === current) ? current : next;
      });
      if (requested && !data.some((v) => v.id === requested)) setMessage("原选音色不存在，已为你切换到默认音色。");
    } catch {
      setMessage("音色列表加载失败，请刷新页面重试。");
    }
  }, []);

  const toDockTrack = useCallback((item: GenerationDto, fallbackIndex = 1) => ({
    id: item.id,
    title: item.voiceSnapshot?.name ? `${item.voiceSnapshot.name} · ${new Date(item.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}` : `版本 ${fallbackIndex}`,
    subtitle: item.input.text ? item.input.text.slice(0, 36) : "语音作品",
    src: item.audioUrl || "",
    format: item.format,
    downloadUrl: item.audioUrl ? `${item.audioUrl}?download=1` : undefined,
  }), []);

  const loadHistory = useCallback(async (projectId?: string) => {
    const requestId = ++historyRequest.current;
    try {
      const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}&limit=100` : "?limit=100";
      const r = await fetch(`/api/generations${qs}`, { cache: "no-store" });
      if (r.ok) {
        const body = await r.json() as { items: GenerationDto[]; total?: number };
        const items = body.items || [];
        const total = typeof body.total === "number" ? body.total : items.length;
        if (requestId === historyRequest.current) {
          setResults(items);
          setTotalResults(total);
          setVisibleVersionCount(20);
          setSelected([]);
          // 若当前项目的有效历史已完整加载，自动清理已被删除/移入回收站的失效分段音频引用
          if (projectId && total <= items.length) {
            const validIds = new Set(items.filter((item) => item.status === "completed" && item.audioUrl).map((item) => item.id));
            setSegments((current) => {
              let changed = false;
              const next = current.map((seg) => {
                if (seg.generationId && !validIds.has(seg.generationId)) {
                  changed = true;
                  return { ...seg, generationId: null, audioUrl: null };
                }
                return seg;
              });
              return changed ? next : current;
            });
          }
          const firstReady = items.find((item) => item.status === "completed" && item.audioUrl);
          if (firstReady && !dock.track) {
            dock.loadTrack(toDockTrack(firstReady, 1));
          }
        }
      }
    } catch { /* ignore */ }
  }, [dock, toDockTrack]);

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

    setSaveError("");
    setProject(nextProject);
    setText(nextText);
    setDirection(nextDirection);
    setSegments(nextSegments);
    setSegmentFailures({});
    setBatchProgress("");
    const rememberedMode = readProjectScriptMode(nextProject.id);
    setScriptMode(rememberedMode ?? (nextSegments.length ? "segments" : "single"));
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
    const params = new URLSearchParams(window.location.search);
    const target = params.get("panel") as Panel | null;
    if (target && panels.some((p) => p.id === target)) setPanel(target);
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
    stopBatch.current = true;
    previewAbort.current?.abort();
    segmentAbort.current?.abort();
    if (pcmDoneTimer.current !== null) window.clearTimeout(pcmDoneTimer.current);
    void stopPcmPlayback(playback.current);
  }, []);

  const activeProjectIdRef = useRef<string | null>(null);
  useEffect(() => { activeProjectIdRef.current = project?.id ?? null; }, [project?.id]);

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
      if (digest === lastSavedDigest.current || activeProjectIdRef.current !== payload.id) return true;
      try {
        const response = await fetch(`/api/projects/${project.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (activeProjectIdRef.current !== payload.id) return true;
        if (!response.ok) {
          const error = await response.json().catch(() => null);
          throw new Error(error?.error || "无法保存草稿");
        }
        lastSavedDigest.current = digest;
        setSaveError("");
        setProjects((list) => list.map((item) => item.id === project.id ? { ...item, ...payload, updatedAt: Date.now() } : item));
        return true;
      } catch (error) {
        if (activeProjectIdRef.current !== payload.id) return true;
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
      setMessage("");
    });
  }

  async function confirmDeleteProject() {
    setDeletingProject(false);
    if (!project || projects.length <= 1 || projectTransition.current || busy || batchRunning || generatingSegmentId || mergingSegments) return;
    const doomedId = project.id;
    projectTransition.current = true;
    setChangingProject(true);
    try {
      await draftQueue.current.catch(() => undefined);
      const response = await fetch(`/api/projects/${doomedId}`, { method: "DELETE" });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        setMessage(body.error || "删除项目失败");
        return;
      }
      const remaining = projects.filter((item) => item.id !== doomedId);
      setProjects(remaining);
      if (remaining[0]) {
        activeProjectIdRef.current = remaining[0].id;
        applyProject(remaining[0], voices, false);
      }
      setSaveError("");
      setMessage("项目已删除，已生成历史记录不受影响。");
    } catch {
      setMessage("网络异常，删除项目失败。");
    } finally {
      projectTransition.current = false;
      setChangingProject(false);
    }
  }

  const filteredVoices = useMemo(
    () => voices.filter((v) =>
      (!query || `${v.name}${v.description}${v.tags.join("")}`.toLowerCase().includes(query.toLowerCase())) &&
      (!origin || (origin === "recent" ? recentIds.includes(v.id) : v.origin === origin)) &&
      (!gender || (() => {
        const g = (v.gender || "").trim().toLowerCase();
        if (g === gender) return true;
        if (gender === "female") return /女|少女|阿姨|母|姐|妹/.test(g);
        if (gender === "male") return /男|少年|大叔|父|哥|弟|学长/.test(g);
        return !/^(female|male)$/.test(g) && !/女|男/.test(g);
      })()) &&
      (!language || v.language === language),
    ),
    [voices, query, origin, gender, language, recentIds],
  );
  const hasVoiceFilter = Boolean(query || origin || language || gender);

  const recentVoiceList = useMemo(() => {
    const map = new Map(voices.map((v) => [v.id, v]));
    const picked = recentIds.map((id) => map.get(id)).filter((v): v is VoiceAssetDto => Boolean(v));
    for (const v of voices) {
      if (picked.length >= 4) break;
      if (!picked.some((item) => item.id === v.id)) picked.push(v);
    }
    return picked.slice(0, 4);
  }, [voices, recentIds]);

  function chooseVoice(id: string, announce = true) {
    setVoiceId(id);
    setPanel("synthesis");
    if (announce) setMessage("音色已切换，随时可以合成。");
    recordRecentVoice(id);
    window.history.replaceState(null, "", `/?panel=synthesis&voiceId=${encodeURIComponent(id)}`);
  }

  function insertTag(tag: string) {
    const node = textArea.current;
    const token = `[${tag}]`;
    const start = node?.selectionStart ?? text.length;
    const end = node?.selectionEnd ?? text.length;
    setText(text.slice(0, start) + token + text.slice(end));
    requestAnimationFrame(() => {
      node?.focus();
      node?.setSelectionRange(start + token.length, start + token.length);
    });
  }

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
    setBusy(true);
    setMessage(streaming ? "正在建立低延迟音频流…" : autoPlay ? "正在生成完整试听…" : "正在合成这段声音…");
    try {
      if (streaming || autoPlay) {
        if (pcmDoneTimer.current !== null) { window.clearTimeout(pcmDoneTimer.current); pcmDoneTimer.current = null; }
        await stopActiveAudio();
        setInstantActive(true);
      }
      const body = {
        projectId: project?.id,
        voiceAssetId: activeVoice.id,
        text: override?.text ?? text,
        direction: override?.direction ?? direction,
        format: streaming ? "pcm16" : autoPlay ? "wav" : format,
      };
      const controller = streaming || autoPlay ? new AbortController() : null;
      previewAbort.current = controller;
      const response = await fetch(streaming ? "/api/generations/stream" : "/api/generations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller?.signal,
      });
      if (!response.ok || !streaming) {
        const value = await response.json();
        if (!response.ok) throw new Error(value.error || "生成失败");
        const created = value as GenerationDto;
        setResults((items) => [created, ...items]);
        setTotalResults((n) => n + 1);
        setSelected((ids) => [created.id, ...ids].slice(0, 2));
        if (created.audioUrl) {
          const track = toDockTrack(created, 1);
          if (autoPlay || autoPlayOnGenerate) dock.playTrack(track);
          else dock.loadTrack(track);
        }
        setInstantActive(false);
        setMessage(autoPlay ? "试听已生成并播放，同时保存到右侧项目版本。" : "作品已生成并加载到底部播放栏。");
        if (created.audioUrl) notifyAudioComplete(autoPlay ? "试听生成完成" : "音频生成完成", "音频已保存到项目版本。");
        return;
      }
      if (!response.body) throw new Error("浏览器没有收到音频流");
      playback.current.nextTime = 0;
      playback.current.carryByte = null;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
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
            setTotalResults((n) => n + 1);
            setSelected((ids) => [event.generation.id, ...ids].slice(0, 2));
            if (event.generation.audioUrl) dock.loadTrack(toDockTrack(event.generation, 1));
            setMessage("试听完成，WAV 已保存。");
            if (event.generation.audioUrl) notifyAudioComplete("试听生成完成", "WAV 音频已保存到项目版本。");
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
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setMessage(error instanceof Error ? error.message : "生成失败");
      }
      await loadHistory(project?.id);
    } finally {
      setBusy(false);
      previewAbort.current = null;
    }
  }

  async function generateSingleSegment(segment: ScriptSegment, notifyOnSuccess = true): Promise<GenerationDto | null> {
    if (!segment.text.trim()) return null;
    setGeneratingSegmentId(segment.id);
    setSegmentFailures((current) => ({ ...current, [segment.id]: "" }));
    setMessage("正在生成分段音频…");
    const controller = new AbortController();
    segmentAbort.current = controller;
    try {
      if (!voices.some((voice) => voice.id === segment.voiceAssetId)) throw new Error("请为本段选择可用的音色。");
      const response = await fetch("/api/generations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          projectId: project?.id,
          voiceAssetId: segment.voiceAssetId,
          text: segment.text,
          direction: segment.direction,
          format,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "分段生成失败");
      const created = body as GenerationDto;
      setSegments((current) => current.map((item) => item.id === segment.id ? { ...item, generationId: created.id, audioUrl: created.audioUrl } : item));
      setResults((items) => [created, ...items]);
      setTotalResults((n) => n + 1);
      if (created.audioUrl) dock.loadTrack(toDockTrack(created, 1));
      setMessage("分段音频已生成，可继续试听或拼接。");
      if (notifyOnSuccess && created.audioUrl) notifyAudioComplete("分段音频生成完成", "音频已保存，可试听或拼接。");
      return created;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setMessage("已中止当前分段生成。");
        return null;
      }
      const msg = error instanceof Error ? error.message : "分段生成失败";
      setSegmentFailures((current) => ({ ...current, [segment.id]: msg }));
      setMessage(msg);
      return null;
    } finally {
      if (segmentAbort.current === controller) segmentAbort.current = null;
      setGeneratingSegmentId(null);
    }
  }

  async function generateAllPendingSegments(failedOnly = false) {
    if (batchRunning || generatingSegmentId || mergingSegments || busy || projectTransition.current) return;
    const pending = segments.filter((seg) => seg.text.trim() && (failedOnly ? segmentFailures[seg.id] : !(seg.generationId && seg.audioUrl)));
    if (!pending.length) return;
    stopBatch.current = false;
    setBatchRunning(true);
    let succeeded = 0;
    let processed = 0;
    try {
      for (const seg of pending) {
        if (stopBatch.current) break;
        setBatchProgress("正在处理 " + (processed + 1) + " / " + pending.length + " · 脚本第 " + (segments.indexOf(seg) + 1) + " 段");
        const result = await generateSingleSegment(seg, false);
        if (stopBatch.current && !result) break;
        if (result) succeeded += 1;
        processed += 1;
      }
      const summary = "成功 " + succeeded + " 段，失败 " + (processed - succeeded) + " 段，未处理 " + (pending.length - processed) + " 段。";
      setBatchProgress(summary);
      setMessage(summary);
      if (succeeded > 0) notifyAudioComplete(stopBatch.current ? "批量音频生成已停止" : "批量音频生成完成", summary);
    } finally {
      setBatchRunning(false);
    }
  }

  async function mergeAllSegments(targetFormat: "wav" | "mp3" | "srt") {
    if (segments.length < 2 || segments.length > 100 || mergingSegments || segments.some((seg) => !seg.generationId || !seg.audioUrl)) return;
    setMergingSegments(true);
    setMessage("正在准备导出…");
    try {
      const response = await fetch("/api/generations/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: project?.id,
          title: project?.title,
          format: targetFormat,
          segments: segments.map((seg) => ({ generationId: seg.generationId, pauseMs: seg.pauseMs, text: seg.text })),
        }),
      });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error || "导出失败");
      }
      if (targetFormat === "srt") {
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
      setTotalResults((n) => n + 1);
      setSelected((ids) => [merged.id, ...ids].slice(0, 2));
      if (merged.audioUrl) {
        dock.loadTrack(toDockTrack(merged, 1));
      }
      setMessage("已合成 " + segments.length + " 段完整音频（" + targetFormat.toUpperCase() + "），可在右侧项目版本中试听或下载。");
      if (merged.audioUrl) notifyAudioComplete("完整音频合成完成", "完整音频已保存到右侧项目版本。");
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

  function addDesignTag(raw: string) {
    const clean = raw.trim().slice(0, 20);
    if (!clean) return;
    setDesignTags((prev) => (prev.includes(clean) || prev.length >= 8 ? prev : [...prev, clean]));
    setDesignTagInput("");
  }

  function toggleDesignTag(tag: string) {
    setDesignTags((prev) => (prev.includes(tag) ? prev.filter((item) => item !== tag) : prev.length >= 8 ? prev : [...prev, tag]));
  }

  async function saveDesign() {
    if (designSaveGuard.current || designSaving || designLocked) return;
    if (!composedPrompt.trim()) { showDesignFeedback({ tone: "warning", text: "请先填写完整的音色描述。" }); return; }
    designSaveGuard.current = true;
    setDesignSaving(true);
    try {
      const response = await fetch("/api/voices/design", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: design.role || "未命名音色", description: composedPrompt, recipe: design, tags: designTags }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        showDesignFeedback({ tone: "warning", text: body.error || "设计音色保存失败，请检查后重试。" });
        return;
      }
      setDesignLocked(true);
      window.setTimeout(() => setDesignLocked(false), 1000);
      showDesignFeedback({ tone: "success", text: "设计音色已成功保存到音色库。" });
      await loadVoices(body.id);
      setVoiceId(body.id);
    } catch (error) {
      showDesignFeedback({ tone: "warning", text: error instanceof Error ? error.message : "网络异常，设计音色保存失败，请重试。" });
    } finally {
      designSaveGuard.current = false;
      setDesignSaving(false);
    }
  }

  useEffect(() => {
    const el = tagRowRef.current;
    if (!el || showAllTags) return;
    const recompute = () => {
      const width = el.clientWidth;
      if (width <= 0) return;
      const reserved = 78 + 56 + 88 + (selectedVoice?.capabilities.singing ? 72 : 0) + 20;
      let remaining = width - reserved;
      let count = 0;
      for (const tag of quickTags) {
        const pillWidth = Math.ceil(tag.length * 12.5 + 34);
        if (remaining >= pillWidth) {
          remaining -= pillWidth;
          count += 1;
        } else {
          break;
        }
      }
      setVisibleQuickCount(Math.max(1, count));
    };
    recompute();
    const observer = new ResizeObserver(recompute);
    observer.observe(el);
    return () => observer.disconnect();
  }, [showAllTags, selectedVoice?.capabilities.singing, scriptMode, panel]);

  function splitSingleTextToSegments() {
    const chunks = splitLongTextIntoChunks(text, 320);
    if (chunks.length < 2) return;
    const targetVoiceId = selectedVoice?.id || voices[0]?.id || "";
    const nextSegments: ScriptSegment[] = chunks.map((chunk, idx) => ({
      id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `seg-${Date.now()}-${idx}`,
      role: "旁白",
      voiceAssetId: targetVoiceId,
      direction: direction.trim(),
      text: chunk,
      pauseMs: defaultPauseMs,
    }));
    updateSegmentsWithFailureCleanup(nextSegments);
    setScriptMode("segments");
    if (project) writeProjectScriptMode(project.id, "segments");
    setMessage(`已将长文本智能拆分为 ${nextSegments.length} 段脚本，可逐段或批量合成。`);
  }

  function updateSegmentsWithFailureCleanup(next: ScriptSegment[]) {
    setSegmentFailures((current) => Object.fromEntries(next.flatMap((segment) => {
      const previous = segments.find((item) => item.id === segment.id);
      return current[segment.id] && previous?.text === segment.text &&
        previous?.direction === segment.direction && previous?.voiceAssetId === segment.voiceAssetId
        ? [[segment.id, current[segment.id]]] : [];
    })));
    setSegments(next);
  }

  const completed = useMemo(() => results.filter((r) => r.status === "completed" && r.audioUrl), [results]);
  const generationFormatMap = useMemo(
    () => Object.fromEntries(results.map((r) => [r.id, r.format])),
    [results],
  );
  const comparison = useMemo(
    () => selected.map((id) => completed.find((r) => r.id === id)).filter((item): item is GenerationDto => Boolean(item)),
    [selected, completed],
  );

  useEffect(() => {
    dock.setComparePair(comparison.map((item, idx) => toDockTrack(item, idx + 1)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comparison]);

  useEffect(() => () => {
    dock.setComparePair([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasText = Boolean(text.trim());
  const designInvalid = !composedPrompt.trim() || /混响|回声|EQ|压缩/i.test(composedPrompt);
  const anySegmentBusy = Boolean(generatingSegmentId) || batchRunning || mergingSegments;

  // Left Column Panel: Single mode = 配音设置 (sole owner of Voice + Format + Director Prompt)
  //                     Multi-segment mode = 角色音色与导演表 + 默认停顿
  const leftConfigPanel = (
    <div className="side-pane-inner">
      <div className="side-pane-head">
        <strong>{scriptMode === "single" ? "配音设置" : "角色配音表"}</strong>
        {scriptMode === "single" && (
          <button type="button" className="link-btn" onClick={() => setVoicePickerOpen(true)}>
            全部音色 ({voices.length})
          </button>
        )}
      </div>
      <div className="side-pane-scroll">
        {scriptMode === "single" ? (
          <div className="panel-body-stack">
            <div className="inspector-block">
              <div className="inspector-block-head"><span>当前音色</span></div>
              {selectedVoice ? (
                <div
                  className={`voice-trigger-card ${voiceToneClass(selectedVoice)}`}
                  onClick={() => setVoicePickerOpen(true)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setVoicePickerOpen(true); } }}
                >
                  <div className="voice-trigger-top">
                    <span className="voice-avatar">{selectedVoice.name.slice(0, 1)}</span>
                    <div className="voice-trigger-copy">
                      <div>
                        <strong>{selectedVoice.name}</strong>
                        <small>{kindLabel(selectedVoice)}</small>
                      </div>
                      <p>{selectedVoice.description}</p>
                    </div>
                    <div onClick={(e) => e.stopPropagation()}>
                      <VoicePreviewButton key={selectedVoice.id} voiceId={selectedVoice.id} initialUrl={selectedVoice.previewAudioUrl} compact />
                    </div>
                  </div>
                  <div className="voice-trigger-tags">
                    <span>{selectedVoice.capabilities.streaming ? "低延迟试听" : "完整试听"}</span>
                    {selectedVoice.tags.slice(0, 2).map((t) => <span key={t}>{t}</span>)}
                    {selectedVoice.capabilities.singing && <span className="accent">支持唱歌</span>}
                  </div>
                </div>
              ) : (
                <button type="button" className="button ghost" onClick={() => setVoicePickerOpen(true)}>选择音色</button>
              )}
            </div>

            {recentVoiceList.length > 0 && (
              <div className="inspector-block">
                <div className="inspector-block-head"><span>最近常用</span></div>
                <div className="quick-voice-grid">
                  {recentVoiceList.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      className={voiceId === v.id ? "quick-voice-btn active" : "quick-voice-btn"}
                      onClick={() => chooseVoice(v.id, false)}
                    >
                      <i>{v.name.slice(0, 1)}</i>
                      <span>{v.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="inspector-block bordered">
              <div className="inspector-block-head"><span>生成格式</span></div>
              <div className="format-grid">
                <button type="button" className={format === "wav" ? "format-card active" : "format-card"} onClick={() => setFormat("wav")}>
                  <strong>WAV 无损</strong>
                  <small>母带级 · 24kHz</small>
                </button>
                <button type="button" className={format === "mp3" ? "format-card active" : "format-card"} onClick={() => setFormat("mp3")}>
                  <strong>MP3 轻量</strong>
                  <small>便于分享传播</small>
                </button>
              </div>
            </div>

            <div className="inspector-block bordered">
              <div className="inspector-block-head">
                <span>导演提示词</span>
                {direction && <button type="button" className="link-btn muted" onClick={() => setDirection("")}>清空</button>}
              </div>
              <textarea
                className="inspector-direction-area"
                rows={4}
                maxLength={4000}
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                placeholder="描述语速、情绪、呼吸感与使用场景…"
              />
              <div className="preset-chip-list">
                {directorPresets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className={direction === preset.value ? "preset-chip active" : "preset-chip"}
                    onClick={() => setDirection(preset.value)}
                    title={preset.value}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <RoleCastPanel
            segments={segments}
            voices={voices}
            format={format}
            defaultPauseMs={defaultPauseMs}
            busy={busy || anySegmentBusy || changingProject}
            onFormatChange={setFormat}
            onDefaultPauseChange={setDefaultPauseMs}
            onChange={updateSegmentsWithFailureCleanup}
          />
        )}
      </div>
    </div>
  );

  // Right Column Panel: Always-visible Project Versions + A/B Compare
  const waveActive = busy || instantActive || anySegmentBusy || dock.playing;
  const waveStatusLabel = busy || anySegmentBusy
    ? "声音正在抵达"
    : instantActive || dock.playing
      ? "正在播放试听"
      : "试听声场";
  const rightVersionsPanel = (
    <div className="side-pane-inner">
      <div className="side-pane-head">
        <strong>项目版本 <em>{Math.max(totalResults, results.length)}</em></strong>
        <button
          type="button"
          className="mini-btn accent"
          disabled={comparison.length !== 2}
          onClick={() => dock.setCompareOpen(!dock.compareOpen)}
        >
          <GitCompareArrows size={12} />
          {dock.compareOpen ? "收起对比" : `A/B (${comparison.length}/2)`}
        </button>
      </div>
      <div className="side-pane-scroll">
        <div className="inspector-versions">
          {results.length === 0 ? (
            <div className="empty-result">
              <Mic2 size={22} />
              <strong>这里还很安静</strong>
              <span>生成后的音频版本会自动出现在这里，勾选 2 个即可 A/B 对比。</span>
            </div>
          ) : (
            <div className="inspector-version-list">
              {results.slice(0, visibleVersionCount).map((result, index) => {
                const isReady = result.status === "completed" && Boolean(result.audioUrl);
                const isChecked = selected.includes(result.id);
                const isDockPlaying = dock.track?.id === result.id && dock.playing;
                return isReady ? (
                  <article key={result.id} className={dock.track?.id === result.id ? "iv-card active" : "iv-card"}>
                    <div className="iv-card-top">
                      <button
                        type="button"
                        className={isChecked ? "compare-check checked" : "compare-check"}
                        aria-pressed={isChecked}
                        aria-label={`勾选 ${result.voiceSnapshot?.name || `版本 ${index + 1}`} 参与 A/B 对比`}
                        onClick={() => setSelected((ids) => ids.includes(result.id) ? ids.filter((id) => id !== result.id) : [result.id, ...ids].slice(0, 2))}
                      >
                        {isChecked && <Check size={12} />}
                      </button>
                      <button
                        type="button"
                        className="iv-copy-trigger"
                        onClick={() => setDetailVersion(result)}
                        title="点击查看完整生成详情"
                      >
                        <strong>{result.voiceSnapshot?.name || `版本 ${index + 1}`}</strong>
                        <small>
                          {result.format.toUpperCase()}
                          {result.durationMs ? ` · ${(result.durationMs / 1000).toFixed(1)}s` : ""}
                          {" · "}
                          {new Date(result.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}
                        </small>
                      </button>
                      <button
                        type="button"
                        className="iv-play-btn"
                        onClick={() => dock.playTrack(toDockTrack(result, index + 1))}
                        aria-label={isDockPlaying ? "暂停" : "播放"}
                      >
                        {isDockPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
                      </button>
                    </div>
                    {result.input.text && (
                      <button type="button" className="iv-excerpt-btn" onClick={() => setDetailVersion(result)} title="点击查看完整生成详情">
                        {result.input.text}
                      </button>
                    )}
                    <div className="iv-actions">
                      <button type="button" onClick={() => setDetailVersion(result)}><Info size={12} />详情</button>
                      <button type="button" onClick={() => retry(result)}><RotateCcw size={12} />重生成</button>
                      <button type="button" onClick={() => copyConfig(result)}><Copy size={12} />复用</button>
                      <a href={`${result.audioUrl}?download=1`} download><ArrowDownToLine size={12} />下载</a>
                    </div>
                  </article>
                ) : (
                  <article key={result.id} className="iv-card failed">
                    <div className="iv-card-top">
                      <button type="button" className="iv-copy-trigger" onClick={() => setDetailVersion(result)} title="点击查看错误详情">
                        <strong>{result.voiceSnapshot?.name || `版本 ${index + 1}`}</strong>
                        <small>{new Date(result.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</small>
                      </button>
                    </div>
                    <p className="version-error" role="alert">{result.error || "生成失败"}</p>
                    <div className="iv-actions">
                      <button type="button" onClick={() => setDetailVersion(result)}><Info size={12} />详情</button>
                      <button type="button" onClick={() => retry(result)}><RotateCcw size={12} />重试</button>
                    </div>
                  </article>
                );
              })}
              {results.length > visibleVersionCount && (
                <button
                  type="button"
                  className="button ghost compact-btn iv-load-more"
                  onClick={() => setVisibleVersionCount((n) => n + 20)}
                >
                  展开更多（剩余 {results.length - visibleVersionCount} 条）
                </button>
              )}
              {totalResults > results.length && (
                <Link href="/history" className="button ghost compact-btn iv-load-more">
                  前往生成历史查看全部 {totalResults} 条
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="studio-shell">
      {/* Original Editorial Studio Hero Header + 3-Column Workflow Tabs */}
      <div className="studio-hero-header">
        <header className="studio-hero-top">
          <span className="eyebrow">声屿声音工作室</span>

          <div className="studio-hero-right">
            {saveError ? (
              <button type="button" className="save-pill error" disabled={changingProject} onClick={() => void saveDraft()}>
                保存失败 · 重试
              </button>
            ) : message ? (
              <span className="save-pill" role="status">
                <i />{message}
              </span>
            ) : null}
            {health && !health.configured ? (
              <div className="connection-key-actions">
                <Link href="/settings" className="health-pill offline" title="前往设置配置 API Key">
                  <Activity size={15} />等待 API Key
                </Link>
                <MimoConsoleLink />
              </div>
            ) : (
              <button
                type="button"
                className={`health-pill ${health?.reachable ? "online" : "offline"}`}
                onClick={() => void checkHealth()}
                disabled={checkingHealth}
                title={`${health?.message || "点击重新检查连接状态"}（点击刷新）`}
              >
                <Activity size={15} className={checkingHealth ? "spin" : ""} />
                <span>{checkingHealth ? "检查连接…" : health?.reachable ? "API 已连接" : health?.configured ? "连接异常" : "等待 API Key"}</span>
              </button>
            )}
            {panel === "synthesis" && (
              <>
                <button type="button" className="drawer-trigger config-trigger" onClick={() => setMobileDrawer("config")}>
                  <SlidersHorizontal size={14} />
                  <span>{scriptMode === "single" ? "配音设置" : "角色表"}</span>
                </button>
                <button type="button" className="drawer-trigger versions-trigger" onClick={() => setMobileDrawer("versions")}>
                  <Clock3 size={14} />
                  <span>版本 ({results.length})</span>
                </button>
              </>
            )}
          </div>
        </header>

        <div className="workflow-tabs" inert={changingProject} role="tablist" aria-label="创作模式">
          {panels.map(({ id, label, hint, icon: Icon }) => (
            <button
              key={id}
              type="button"
              id={`studio-tab-${id}`}
              className={panel === id ? "active" : ""}
              onClick={() => setPanel(id)}
              role="tab"
              aria-selected={panel === id}
              aria-controls={`studio-panel-${id}`}
            >
              <Icon size={18} />
              <span>
                <strong>{label}</strong>
                <small>{hint}</small>
              </span>
            </button>
          ))}
        </div>
        {panel === "synthesis" && (
          <div className="synthesis-project-bar">
            <div className="synthesis-project-left">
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
                  <button
                    type="button"
                    className="project-icon-btn"
                    disabled={changingProject || busy || anySegmentBusy}
                    onClick={() => void changeProject(createProject)}
                    title="新建项目"
                    aria-label="新建项目"
                  >
                    <FolderPlus size={14} /><span>新建</span>
                  </button>
                  <button
                    type="button"
                    className="project-icon-btn danger"
                    disabled={projects.length <= 1 || changingProject || busy || anySegmentBusy}
                    onClick={() => setDeletingProject(true)}
                    title={projects.length <= 1 ? "至少保留一个项目" : "删除当前项目"}
                    aria-label="删除当前项目"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
              <input
                className="project-title"
                disabled={changingProject}
                aria-label="项目名称"
                value={project?.title ?? "正在建立项目"}
                maxLength={120}
                onChange={(e) => project && setProject({ ...project, title: e.target.value })}
              />
            </div>

            <div className="result-hero horizontal">
              <div className="result-hero-meta">
                <span className="live-label">
                  {waveActive && <i />}
                  {waveStatusLabel}
                </span>
                <p>
                  {scriptMode === "segments" ? `${segments.length} 段脚本` : `${selectedVoice?.name || "未选音色"} · ${format.toUpperCase()}`}
                </p>
              </div>
              <WaveRibbon active={waveActive} />
            </div>
          </div>
        )}
      </div>

      {/* Panel 1: 3-Column Synthesis Workbench (Left Config | Center Pure Canvas | Right Versions) */}
      {panel === "synthesis" && (
        <div className="studio-workbench three-col" inert={changingProject} role="tabpanel" id="studio-panel-synthesis" aria-labelledby="studio-tab-synthesis">
          {/* Left Pane: 配音设置 (Single) / 角色配音表 (Multi-segment) */}
          <aside className="studio-left-panel">{leftConfigPanel}</aside>

          {/* Center Pane: Distraction-Free Script Canvas */}
          <section className="studio-canvas">
            <div className="canvas-subhead">
              <div className="segmented compact-seg" role="group" aria-label="脚本模式">
                <button
                  type="button"
                  className={scriptMode === "single" ? "active" : ""}
                  onClick={() => { setScriptMode("single"); if (project) writeProjectScriptMode(project.id, "single"); }}
                >
                  单段文本
                </button>
                <button
                  type="button"
                  className={scriptMode === "segments" ? "active" : ""}
                  onClick={() => { setScriptMode("segments"); if (project) writeProjectScriptMode(project.id, "segments"); }}
                >
                  <Layers size={13} />多段 / 多角色脚本{segments.length ? ` (${segments.length})` : ""}
                </button>
              </div>
              <div className="canvas-subhead-right">
                {scriptMode === "single" && selectedVoice && (
                  <button type="button" className="mobile-voice-pill" onClick={() => setVoicePickerOpen(true)}>
                    <i>{selectedVoice.name.slice(0, 1)}</i>
                    <span>{selectedVoice.name}</span>
                    <ChevronDown size={13} />
                  </button>
                )}
                {scriptMode === "single" ? (
                  <span className={`counter${text.length > 15000 ? " warn" : ""}`}>{text.length.toLocaleString()} / 16,000 字</span>
                ) : (
                  <span className="counter">
                    {segments.filter((s) => s.generationId && s.audioUrl).length} / {segments.length} 段就绪
                  </span>
                )}
              </div>
            </div>

            <div className="studio-doc-card">
              {scriptMode === "single" ? (
                <>
                  {/* Subtle Active Voice & Direction Cue Strip */}
                  <div className="doc-paper-cue-bar">
                    {selectedVoice && (
                      <span className="cue-voice-pill">
                        <i />{selectedVoice.name}
                      </span>
                    )}
                    {direction.trim() && (
                      <span className="cue-dir-text" title={direction}>{direction}</span>
                    )}
                  </div>

                  {text.trim().length >= 500 && (
                    <div className="long-text-banner" role="status">
                      <span>当前文本共 {text.trim().length.toLocaleString()} 字，拆分为多段合成更稳定且支持分段试听与拼接。</span>
                      <button type="button" className="button ghost compact-btn" onClick={splitSingleTextToSegments}>
                        <Layers size={13} />一键拆分到多段
                      </button>
                    </div>
                  )}

                  {/* Pure Writing Area */}
                  <div className="doc-editor-body">
                    <textarea
                      ref={textArea}
                      className="doc-script-textarea"
                      value={text}
                      maxLength={16000}
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(event) => {
                        if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !busy && selectedVoice && hasText) {
                          event.preventDefault();
                          void generate(false);
                        }
                      }}
                      placeholder="在这里输入想让声音说出的内容… 左侧调整音色与导演提示词，按 Ctrl+Enter 快速合成音频。"
                    />
                    {!hasText && (
                      <div className="doc-starters">
                        <span>快速填入示例：</span>
                        {scriptStarters.map((starter) => (
                          <button key={starter.label} type="button" className="mini-btn" onClick={() => setText(starter.text)}>
                            {starter.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Anchored Bottom Action & Emotion Tags Bar */}
                  <footer className="doc-editor-footer">
                    <div ref={tagRowRef} className={showAllTags ? "doc-tag-row expanded" : "doc-tag-row"}>
                      <span className="doc-tag-label">细粒度标签:</span>
                      {(showAllTags ? allAudioTags : quickTags.slice(0, visibleQuickCount)).map((tag, idx) => (
                        <button key={tag} type="button" className={`tag-pill tag-tone-${(idx % 4) + 1}`} onClick={() => insertTag(tag)}>
                          [{tag}]
                        </button>
                      ))}
                      <button type="button" className="tag-more-btn" onClick={() => setShowAllTags((v) => !v)}>
                        {showAllTags ? "收起" : "更多 +"}
                      </button>
                      {selectedVoice?.capabilities.singing && (
                        <button
                          type="button"
                          className="tag-pill accent"
                          onClick={() => setText((v) => v.startsWith("(唱歌)") ? v : `(唱歌)${v}`)}
                        >
                          <Music2 size={12} />唱歌
                        </button>
                      )}
                      <button type="button" className="tag-clear-btn" onClick={clearInlineTags} title="一键移除所有 [标签] 与 (唱歌)">
                        <Eraser size={12} />清除标签
                      </button>
                    </div>

                    <div className="doc-cta-row">
                      <div className="doc-cta-meta">
                        <span className="voice-dot-chip">
                          <i />{selectedVoice ? `${selectedVoice.name} · ${format.toUpperCase()}` : "请先选择音色"}
                        </span>
                        {hasText && <small>预计约 {Math.max(2, Math.round(text.trim().length / 5))} 秒</small>}
                      </div>
                      <div className="doc-cta-actions">
                        <button
                          type="button"
                          className="button ghost"
                          disabled={busy || !selectedVoice || !hasText}
                          onClick={() => void generate(Boolean(selectedVoice?.capabilities.streaming), !selectedVoice?.capabilities.streaming)}
                        >
                          <Play size={15} />即时试听
                        </button>
                        {instantActive && (
                          <button type="button" className="preview-close standalone" onClick={() => void stopInstantPreview()} aria-label="关闭即时试听" title="关闭即时试听">
                            <X size={15} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="button primary"
                          title="快捷键 Ctrl+Enter"
                          disabled={busy || !selectedVoice || !hasText}
                          onClick={() => void generate(false)}
                        >
                          {busy ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
                          {busy ? "正在合成…" : "生成音频"}
                        </button>
                      </div>
                    </div>
                  </footer>
                </>
              ) : (
                <ScriptSegmentsEditor
                  key={project?.id}
                  segments={segments}
                  onChange={updateSegmentsWithFailureCleanup}
                  voices={voices}
                  defaultVoiceId={voiceId}
                  defaultDirection={direction}
                  sourceScript={text}
                  format={format}
                  generationFormats={generationFormatMap}
                  defaultPauseMs={defaultPauseMs}
                  onDefaultPauseChange={setDefaultPauseMs}
                  generatingId={generatingSegmentId}
                  batchRunning={batchRunning}
                  merging={mergingSegments}
                  onGenerateSegment={async (seg) => { await generateSingleSegment(seg); }}
                  onGenerateAll={() => generateAllPendingSegments()}
                  onRetryFailed={() => generateAllPendingSegments(true)}
                  onStopBatch={() => {
                    stopBatch.current = true;
                    segmentAbort.current?.abort();
                    setBatchProgress("已中止批量生成。");
                  }}
                  failures={segmentFailures}
                  batchProgress={batchProgress}
                  locked={busy || changingProject}
                  onMergeAll={mergeAllSegments}
                />
              )}
            </div>
          </section>

          {/* Right Pane: Project Versions (always visible on wide screens) */}
          <aside className="studio-right-panel">{rightVersionsPanel}</aside>
        </div>
      )}

      {/* Panel 2: Voice Design */}
      {panel === "design" && (
        <div className="studio-subpage" role="tabpanel" id="studio-panel-design" aria-labelledby="studio-tab-design">
          <div className="creation-split">
            <section className="creation-form-card">
              <div className="creation-card-head">
                <span className="eyebrow">VOICE DESIGN · 设计音色</span>
                <h2>用自然语言描述理想音色</h2>
                <p>从年龄、质地、情绪与节奏描绘你理想中的声线。</p>
              </div>
              <div className="field-grid two">
                {Object.entries({ age: "年龄", gender: "性别", texture: "声音质感", emotion: "气质", pace: "节奏", role: "角色名称" }).map(([key, label]) => (
                  <label key={key} className="studio-field">
                    <span>{label}</span>
                    <input
                      value={design[key as keyof typeof design]}
                      onChange={(e) => { setDesign((v) => ({ ...v, [key]: e.target.value })); setDesignPrompt(""); }}
                    />
                  </label>
                ))}
              </div>
              <label className="studio-field">
                <span>最终音色描述</span>
                <textarea className="prompt-area" value={composedPrompt} onChange={(e) => setDesignPrompt(e.target.value)} />
              </label>
              <div className="studio-field">
                <span>音色标签（方便在音色库分类与检索，最多 8 个）</span>
                <div className="voice-tag-editor">
                  <div className="voice-tag-selected">
                    {designTags.map((tag) => (
                      <span key={tag} className="voice-tag-chip">
                        {tag}
                        <button type="button" onClick={() => toggleDesignTag(tag)} aria-label={`移除标签 ${tag}`}><X size={11} /></button>
                      </span>
                    ))}
                    <div className="voice-tag-input-row">
                      <input
                        value={designTagInput}
                        maxLength={20}
                        onChange={(e) => setDesignTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addDesignTag(designTagInput);
                          }
                        }}
                        placeholder="输入自定义标签后回车…"
                      />
                      <button type="button" className="mini-btn" disabled={!designTagInput.trim() || designTags.length >= 8} onClick={() => addDesignTag(designTagInput)}>
                        <Plus size={12} />添加
                      </button>
                    </div>
                  </div>
                  <div className="voice-tag-suggestions">
                    {designTagPresets.map((tag) => (
                      <button key={tag} type="button" className={designTags.includes(tag) ? "preset-chip active" : "preset-chip"} onClick={() => toggleDesignTag(tag)}>
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {/混响|回声|EQ|压缩/i.test(composedPrompt) && (
                <p className="warning">请删除后期效果词，只保留声线、年龄、气质与节奏。</p>
              )}
            </section>

            <aside className="creation-preview-card tone-user">
              <div className="design-preview-head">
                <span className="voice-avatar lg">{(design.role || "声").slice(0, 1)}</span>
                <div>
                  <strong>{design.role || "未命名音色"}</strong>
                  <small>{design.age} · {design.gender}</small>
                </div>
              </div>
              <blockquote className="design-preview-quote">“{composedPrompt}”</blockquote>
              {designTags.length > 0 && (
                <div className="record-tags">
                  {designTags.map((tag) => <em key={tag}>{tag}</em>)}
                </div>
              )}
              <div className="creation-preview-actions">
                <InlineAudioPreview
                  cacheKey={composedPrompt}
                  disabled={designInvalid}
                  request={(signal) => fetch("/api/voices/design/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description: composedPrompt }), signal })}
                />
                <button type="button" className="button primary" disabled={designSaving || designLocked || designInvalid} onClick={() => void saveDesign()}>
                  <Save size={15} />{designSaving ? "正在保存" : designLocked ? "保存成功" : "保存到音色库"}
                </button>
              </div>
            </aside>
          </div>
        </div>
      )}

      {/* Panel 3: Voice Clone */}
      {panel === "clone" && (
        <div className="studio-subpage" role="tabpanel" id="studio-panel-clone" aria-labelledby="studio-tab-clone">
          <div className="creation-split">
            <section className="creation-form-card">
              <div className="creation-card-head">
                <span className="eyebrow">VOICE CLONING · 克隆音色</span>
                <h2>从授权声音样本创建专属音色</h2>
                <p>上传或录制 MP3 / WAV，平台会自动裁剪首尾静音并将样本安全保存在本机。</p>
              </div>
              <ClonePanel onCreated={(id) => void loadVoices(id)} />
            </section>
            <aside className="creation-preview-card">
              <h3>样本质量建议</h3>
              <ul className="checklist">
                <li><Check size={14} /><span>单人清晰朗读，无背景音乐与明显混响</span></li>
                <li><Check size={14} /><span>建议 10–30 秒自然语速，避免过大爆音</span></li>
                <li><Check size={14} /><span>样本保存于本机工作区，可随时复用</span></li>
              </ul>
              <p className="helper-text">保存后可在「语音合成」与「多段脚本」中直接选用该克隆音色。</p>
            </aside>
          </div>
        </div>
      )}

      {/* Voice Picker Modal */}
      {voicePickerOpen && (
        <div className="modal-backdrop" onMouseDown={() => setVoicePickerOpen(false)}>
          <div className="modal-panel" role="dialog" aria-modal="true" aria-label="选择配音音色" onMouseDown={(e) => e.stopPropagation()}>
            <header className="modal-head">
              <div>
                <h2>选择配音音色</h2>
                <p>搜索、筛选并试听全部可用音色，点击即切换到创作台。</p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setVoicePickerOpen(false)} aria-label="关闭音色选择">
                <X size={17} />
              </button>
            </header>

            <div className="voice-modal-filters">
              <label className="search-box">
                <Search size={15} />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索音色名称、风格或场景…" autoFocus />
              </label>
              <select aria-label="按来源筛选音色" value={origin} onChange={(e) => setOrigin(e.target.value)}>
                <option value="">全部来源</option>
                <option value="official">官方预置</option>
                <option value="builtin">内置设计</option>
                <option value="user">我的音色</option>
                <option value="recent">最近使用</option>
              </select>
              <select aria-label="按语言筛选音色" value={language} onChange={(e) => setLanguage(e.target.value)}>
                <option value="">全部语言</option>
                <option value="zh">中文</option>
                <option value="en">English</option>
              </select>
              <select aria-label="按声线筛选音色" value={gender} onChange={(e) => setGender(e.target.value)}>
                <option value="">全部声线</option>
                <option value="female">女声</option>
                <option value="male">男声</option>
                <option value="neutral">中性</option>
              </select>
            </div>

            <div className="voice-modal-grid">
              {filteredVoices.map((v) => {
                const isSelected = voiceId === v.id;
                return (
                  <div
                    key={v.id}
                    className={`${isSelected ? "voice-modal-item selected" : "voice-modal-item"} ${voiceToneClass(v)}`}
                    onClick={() => { chooseVoice(v.id, false); setVoicePickerOpen(false); }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); chooseVoice(v.id, false); setVoicePickerOpen(false); } }}
                  >
                    <span className="voice-avatar">{v.name.slice(0, 1)}</span>
                    <div className="voice-modal-copy">
                      <div>
                        <strong>{v.name}</strong>
                        <small>{kindLabel(v)}</small>
                      </div>
                      <p>{v.description}</p>
                    </div>
                    <div onClick={(e) => e.stopPropagation()}>
                      <VoicePreviewButton voiceId={v.id} initialUrl={v.previewAudioUrl} compact />
                    </div>
                  </div>
                );
              })}
              {!filteredVoices.length && (
                <div className="voice-modal-empty">
                  <p>没有匹配的音色，换个关键词或筛选条件试试。</p>
                  {hasVoiceFilter && (
                    <button type="button" className="button ghost compact-btn" onClick={() => { setQuery(""); setOrigin(""); setLanguage(""); setGender(""); }}>
                      重置筛选
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Responsive Slide-Over Drawers for Narrow Screens */}
      {mobileDrawer !== "none" && (
        <div className="detail-backdrop" onMouseDown={() => setMobileDrawer("none")}>
          <aside className="detail-drawer compact-drawer" role="dialog" aria-modal="true" aria-label={mobileDrawer === "config" ? "配音配置" : "项目版本"} onMouseDown={(e) => e.stopPropagation()}>
            <button type="button" className="drawer-close" onClick={() => setMobileDrawer("none")} aria-label="关闭面板">
              <X size={17} />
            </button>
            {mobileDrawer === "config" ? leftConfigPanel : rightVersionsPanel}
          </aside>
        </div>
      )}

      <GenerationDetailDrawer
        detail={detailVersion}
        onClose={() => setDetailVersion(null)}
        onCopyConfig={copyConfig}
        onRetry={retry}
        onCopyError={setMessage}
      />

      {designFeedback && <div className={`feedback-toast ${designFeedback.tone}`} role="status" aria-live="polite">{designFeedback.text}</div>}
      <ConfirmDialog
        open={deletingProject}
        danger
        title={`删除项目“${project?.title || ""}”？`}
        description="项目的草稿文本与分段编排会被移除，但已经生成的音频和历史记录会完整保留。"
        confirmText="删除项目"
        onConfirm={() => void confirmDeleteProject()}
        onCancel={() => setDeletingProject(false)}
      />
    </div>
  );
}
