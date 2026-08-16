"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Activity, ArrowDownToLine, Check, Copy, Headphones, LoaderCircle, Mic2, Music2, Play, RotateCcw, Save, Search, Sparkles, WandSparkles, Waves, X } from "lucide-react";
import { ClonePanel } from "@/components/clone-panel";
import { InlineAudioPreview } from "@/components/inline-audio-preview";
import { VoicePreviewButton } from "@/components/voice-preview-button";
import { WaveRibbon } from "@/components/wave-ribbon";
import { claimExclusiveAudio, playExclusiveAudio, playPcm16Chunk, stopActiveAudio, stopPcmPlayback } from "@/lib/browser-audio";
import type { GenerationDto, StreamEvent, VoiceAssetDto } from "@/lib/types";

type Panel = "synthesis" | "design" | "clone";
type Project = { id: string; title: string; script: string; defaultMode: string };
type SaveFeedback = { tone: "success" | "warning"; text: string };
const panels: Array<{ id: Panel; label: string; hint: string; icon: typeof Mic2 }> = [
  { id: "synthesis", label: "合成音频", hint: "使用任意已有音色", icon: Waves },
  { id: "design", label: "设计音色", hint: "用描述创造声音", icon: WandSparkles },
  { id: "clone", label: "克隆音色", hint: "使用授权声音样本", icon: Headphones },
];
const audioTags = ["开心", "悲伤", "愤怒", "温柔", "紧张", "轻笑", "大笑", "抽泣", "深呼吸", "叹气", "小声", "提高音量", "语速加快", "停顿片刻", "气声", "沙哑"];

function kindLabel(voice: VoiceAssetDto) { return voice.kind === "preset" ? "官方预置" : voice.origin === "builtin" ? "内置设计" : voice.kind === "clone" ? "克隆音色" : "我的设计"; }

export function StudioClient() {
  const [panel, setPanel] = useState<Panel>("synthesis"); const [voices, setVoices] = useState<VoiceAssetDto[]>([]); const [voiceId, setVoiceId] = useState("");
  const [text, setText] = useState("雨停以后，城市像刚刚醒来。我们把脚步放慢一点，听见风从树梢经过，也听见自己真正想说的话。");
  const [direction, setDirection] = useState("温暖、松弛，像在傍晚的电台里与一位老朋友说话；语速稍慢，句尾自然收住。");
  const [query, setQuery] = useState(""); const [origin, setOrigin] = useState(""); const [gender, setGender] = useState(""); const [language, setLanguage] = useState("");
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [design, setDesign] = useState({ age: "二十多岁", gender: "女性", texture: "清澈、带一点空气感", emotion: "亲切而笃定", pace: "舒缓自然", role: "深夜电台主播" });
  const [designPrompt, setDesignPrompt] = useState(""); const [format, setFormat] = useState<"wav" | "mp3">("wav"); const [results, setResults] = useState<GenerationDto[]>([]); const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false); const [instantActive, setInstantActive] = useState(false); const [message, setMessage] = useState(""); const [health, setHealth] = useState<{ configured: boolean; reachable: boolean; message: string } | null>(null); const [project, setProject] = useState<Project | null>(null); const [savedAt, setSavedAt] = useState<number | null>(null);
  const [designSaving, setDesignSaving] = useState(false); const [designLocked, setDesignLocked] = useState(false); const [designFeedback, setDesignFeedback] = useState<SaveFeedback | null>(null);
  const textArea = useRef<HTMLTextAreaElement>(null); const playback = useRef<{ context?: AudioContext; nextTime: number }>({ nextTime: 0 });
  const previewAbort = useRef<AbortController | null>(null); const previewAudio = useRef<HTMLAudioElement | null>(null);
  const designSaveGuard = useRef(false);
  const selectedVoice = voices.find((item) => item.id === voiceId) || null;
  const composedPrompt = useMemo(() => designPrompt || `${design.age}的${design.gender}声音，${design.texture}；说话${design.emotion}，节奏${design.pace}，像一位${design.role}。`, [design, designPrompt]);

  const loadVoices = useCallback(async (preferId?: string) => {
    try {
      const response = await fetch("/api/voices"); if (!response.ok) return; const data = await response.json() as VoiceAssetDto[]; setVoices(data);
      const requested = preferId || new URLSearchParams(window.location.search).get("voiceId") || "";
      const next = data.find((v) => v.id === requested)?.id || data.find((v) => v.id === "system-preset-冰糖")?.id || data[0]?.id || "";
      setVoiceId((current) => current && data.some((v) => v.id === current) ? current : next);
      if (requested && !data.some((v) => v.id === requested)) setMessage("原选音色不存在，已为你切换到默认音色。");
    } catch { setMessage("音色列表加载失败，请刷新页面重试。"); }
  }, []);
  const loadHistory = useCallback(async () => { try { const r = await fetch("/api/generations"); if (r.ok) setResults((await r.json()).items.slice(0, 8)); } catch { /* 历史加载失败不打断创作 */ } }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search); const target = params.get("panel") as Panel | null; if (target && panels.some((p) => p.id === target)) setPanel(target);
    setRecentIds(JSON.parse(localStorage.getItem("shengyu-recent-voices") || "[]"));
    void loadVoices(); void loadHistory();
    fetch("/api/health/mimo").then((r) => r.json()).then(setHealth).catch(() => setHealth({ configured: true, reachable: false, message: "本地服务连接失败，请刷新重试" }));
    // 服务端 GET 在项目列表为空时会自动创建首个项目，这里不再主动 POST，避免双开页面重复创建。
    fetch("/api/projects").then((r) => r.json()).then((items: Project[]) => { if (items[0]) { setProject(items[0]); setText((current) => items[0].script || current); } }).catch(() => undefined);
  }, [loadVoices, loadHistory]);
  useEffect(() => { if (!project) return; const timer = setTimeout(() => fetch(`/api/projects/${project.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: project.title, script: text, defaultMode: "preset" }) }).then((response) => { if (response.ok) setSavedAt(Date.now()); }).catch(() => undefined), 700); return () => clearTimeout(timer); }, [project, text]);

  const filteredVoices = useMemo(() => voices.filter((v) => (!query || `${v.name}${v.description}${v.tags.join("")}`.toLowerCase().includes(query.toLowerCase())) && (!origin || (origin === "recent" ? recentIds.includes(v.id) : v.origin === origin)) && (!gender || v.gender === gender) && (!language || v.language === language)), [voices, query, origin, gender, language, recentIds]);
  function chooseVoice(id: string) { setVoiceId(id); setPanel("synthesis"); setMessage("音色已就位，现在可以开始合成。"); const recent = JSON.parse(localStorage.getItem("shengyu-recent-voices") || "[]") as string[]; const next = [id, ...recent.filter((v) => v !== id)].slice(0, 8); localStorage.setItem("shengyu-recent-voices", JSON.stringify(next)); setRecentIds(next); window.history.replaceState(null, "", `/?panel=synthesis&voiceId=${encodeURIComponent(id)}`); }
  function insertTag(tag: string) { const node = textArea.current; const token = `[${tag}]`; const start = node?.selectionStart ?? text.length; const end = node?.selectionEnd ?? text.length; setText(text.slice(0, start) + token + text.slice(end)); requestAnimationFrame(() => { node?.focus(); node?.setSelectionRange(start + token.length, start + token.length); }); }

  async function generate(streaming: boolean, autoPlay = false, override?: { voiceAssetId?: string; text?: string; direction?: string }) {
    if (busy || !selectedVoice) return;
    const activeVoice = (override?.voiceAssetId && voices.find((v) => v.id === override.voiceAssetId)) || selectedVoice;
    setBusy(true); if (streaming || autoPlay) setInstantActive(true); setMessage(streaming ? "正在建立低延迟音频流…" : autoPlay ? "正在生成完整试听…" : "正在合成这段声音…");
    try {
      if (streaming || autoPlay) await stopActiveAudio();
      const body = { projectId: project?.id, voiceAssetId: activeVoice.id, text: override?.text ?? text, direction: override?.direction ?? direction, format: streaming ? "pcm16" : autoPlay ? "wav" : format };
      const controller = streaming || autoPlay ? new AbortController() : null; previewAbort.current = controller;
      const response = await fetch(streaming ? "/api/generations/stream" : "/api/generations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: controller?.signal });
      if (!response.ok || !streaming) { const value = await response.json(); if (!response.ok) throw new Error(value.error || "生成失败"); setResults((items) => [value, ...items]); setSelected((ids) => [value.id, ...ids].slice(0, 2)); if (autoPlay && value.audioUrl) { const player = new Audio(value.audioUrl); previewAudio.current = player; player.onended = () => setInstantActive(false); await playExclusiveAudio(player); } setMessage(autoPlay ? "试听已生成并播放，同时保存到最近版本。" : "作品已生成并保存。"); return; }
      if (!response.body) throw new Error("浏览器没有收到音频流"); playback.current.nextTime = 0; const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = "";
      await claimExclusiveAudio(async () => { controller?.abort(); await stopPcmPlayback(playback.current); setInstantActive(false); });
      while (true) { const { done, value } = await reader.read(); buffer += decoder.decode(value, { stream: !done }); const lines = buffer.split("\n"); buffer = lines.pop() || ""; for (const line of lines) { if (!line) continue; const event = JSON.parse(line) as StreamEvent; if (event.type === "audio") playPcm16Chunk(event.data, playback.current); if (event.type === "done") { setResults((items) => [event.generation, ...items]); setMessage("试听完成，WAV 已保存。"); } if (event.type === "error") throw new Error(event.message); } if (done) break; }
    } catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) setMessage(error instanceof Error ? error.message : "生成失败"); await loadHistory(); } finally { setBusy(false); previewAbort.current = null; }
  }
  async function stopInstantPreview() { previewAbort.current?.abort(); previewAudio.current?.pause(); previewAudio.current = null; await stopPcmPlayback(playback.current); setInstantActive(false); setBusy(false); setMessage("即时试听已关闭。"); }
  function retry(result: GenerationDto) {
    const override: { voiceAssetId?: string; text?: string; direction?: string } = { text: result.input.text };
    if (result.voiceSnapshot?.id) override.voiceAssetId = result.voiceSnapshot.id;
    if ("direction" in result.input && result.input.direction) override.direction = result.input.direction;
    void generate(false, false, override);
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
  return <div className="studio-page">
    <header className="page-header"><div><span className="eyebrow">MiMo-V2.5-TTS 声音工作室</span><input className="project-title" aria-label="项目名称" value={project?.title || "正在建立项目"} onChange={(e) => project && setProject({ ...project, title: e.target.value })} /></div>{health && !health.configured ? <Link href="/settings" className="health-pill offline" title="前往设置配置 MiMo API Key"><Activity size={15} />等待 API Key</Link> : <div className={`health-pill ${health?.reachable ? "online" : "offline"}`} title={health?.message || "检查本地服务与 MiMo 连接状态"}><Activity size={15} />{health?.reachable ? "API 已连接" : health?.configured ? "连接异常" : "等待 API Key"}</div>}</header>
    <div className="workflow-tabs" role="tablist" aria-label="创作模式">{panels.map(({ id, label, hint, icon: Icon }) => <button key={id} id={`studio-tab-${id}`} className={panel === id ? "active" : ""} onClick={() => setPanel(id)} role="tab" aria-selected={panel === id} aria-controls={`studio-panel-${id}`}><Icon size={18} /><span><strong>{label}</strong><small>{hint}</small></span></button>)}</div>

    {panel === "synthesis" && <div className="studio-grid synthesis-workbench" role="tabpanel" id="studio-panel-synthesis" aria-labelledby="studio-tab-synthesis"><section className="script-panel">
      <div className="panel-title"><div><span className="eyebrow">合成音频</span><h2>选择音色并合成音频</h2></div><span className={`counter${text.length > 15000 ? " warn" : ""}`}>{text.length} / 16000 字</span></div>
      <div className="voice-browser"><div className="voice-browser-tools"><label className="search-box"><Search size={15} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索音色、场景或风格" /></label><select aria-label="按来源筛选音色" value={origin} onChange={(e) => setOrigin(e.target.value)}><option value="">全部来源</option><option value="official">官方预置</option><option value="builtin">内置设计</option><option value="user">我的音色</option><option value="recent">最近使用</option></select><select aria-label="按语言筛选音色" value={language} onChange={(e) => setLanguage(e.target.value)}><option value="">全部语言</option><option value="zh">中文</option><option value="en">English</option></select><select aria-label="按声线筛选音色" value={gender} onChange={(e) => setGender(e.target.value)}><option value="">全部声线</option><option value="female">女声</option><option value="male">男声</option><option value="neutral">中性</option></select></div>
        <div className="voice-pick-list">{filteredVoices.map((v) => <button key={v.id} className={`${voiceId === v.id ? "voice-pick selected" : "voice-pick"} tone-${v.kind === "clone" ? "clone" : v.origin}`} onClick={() => setVoiceId(v.id)}><i>{v.name.slice(0, 1)}</i><span><strong>{v.name}</strong><small>{kindLabel(v)} · {v.tags.slice(0, 2).join(" / ") || "自定义"}</small></span>{voiceId === v.id && <Check size={15} />}</button>)}{!filteredVoices.length && <p className="voice-pick-empty">没有匹配的音色，换个关键词或筛选条件试试。</p>}</div></div>
      {selectedVoice && <div className={`selected-voice-card tone-${selectedVoice.kind === "clone" ? "clone" : selectedVoice.origin}`}><div className="voice-orbit"><span>{selectedVoice.name.slice(0, 1)}</span></div><div><small>{kindLabel(selectedVoice)}</small><h3>{selectedVoice.name}</h3><p>{selectedVoice.description}</p><div className="capability-row"><span>{selectedVoice.capabilities.streaming ? "低延迟试听" : "完整生成试听"}</span><span>导演指令</span><span>细粒度标签</span>{selectedVoice.capabilities.singing && <span>唱歌</span>}</div></div><VoicePreviewButton key={selectedVoice.id} voiceId={selectedVoice.id} initialUrl={selectedVoice.previewAudioUrl} /></div>}
      <label className="direction-field">导演指令<textarea value={direction} onChange={(e) => setDirection(e.target.value)} placeholder="描述语速、情绪、语气和使用场景" /></label>
      <label className="script-field">播报文本<textarea ref={textArea} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !busy && selectedVoice && text.trim()) { event.preventDefault(); void generate(false); } }} placeholder="输入想让声音说出的内容，Ctrl+Enter 快速生成" /></label>
      <div className="tag-tray"><div><span>细粒度标签</span><small>点击插入光标位置 · Ctrl+Enter 快速生成</small></div><div className="tags">{audioTags.map((tag) => <button key={tag} onClick={() => insertTag(tag)}>[{tag}]</button>)}{selectedVoice?.capabilities.singing && <button className="sing-tag" onClick={() => setText((v) => v.startsWith("唱歌") ? v : `(唱歌)${v}`)}><Music2 size={13} />唱歌</button>}</div></div>
    </section><aside className="result-panel"><div className="result-hero"><span className="live-label">{busy ? "声音正在抵达" : "试听声场"}</span><WaveRibbon active={busy} /><p>{selectedVoice ? `当前：${selectedVoice.name}` : "请先选择音色"}</p></div><div className="generate-controls"><label>导出格式<select value={format} onChange={(e) => setFormat(e.target.value as "wav" | "mp3")}><option value="wav">WAV · 无损</option><option value="mp3">MP3 · 轻量</option></select></label><div><button className="button ghost" disabled={busy || !selectedVoice || !text} onClick={() => generate(Boolean(selectedVoice?.capabilities.streaming), !selectedVoice?.capabilities.streaming)}><Play size={17} />即时试听</button>{instantActive && <button className="preview-close standalone" onClick={stopInstantPreview} aria-label="关闭即时试听" title="关闭即时试听"><X size={17} /></button>}<button className="button primary" title="快捷键 Ctrl+Enter" disabled={busy || !selectedVoice || !text} onClick={() => generate(false)}>{busy ? <LoaderCircle className="spin" size={18} /> : <Sparkles size={18} />}生成文件</button></div></div><p className="status-message" role="status"><Save size={14} />{message || savedAtLabel}</p><div className="version-header"><h3>最近版本</h3><span>选择 2 个进行 A/B 对比</span></div><div className="version-list">{results.slice(0, 5).map((result, index) => result.status === "completed" && result.audioUrl
      ? <article key={result.id} className={selected.includes(result.id) ? "version-card selected" : "version-card"}><button className="compare-check" aria-pressed={selected.includes(result.id)} aria-label={`选择 ${result.voiceSnapshot?.name || `版本 ${index + 1}`} 参与 A/B 对比`} onClick={() => setSelected((ids) => ids.includes(result.id) ? ids.filter((id) => id !== result.id) : [result.id, ...ids].slice(0, 2))}>{selected.includes(result.id) && <Check size={13} />}</button><div className="version-copy"><span>{result.voiceSnapshot?.name || `版本 ${index + 1}`}</span><small>{new Date(result.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</small></div><audio controls src={result.audioUrl || undefined} /><div className="version-actions"><button onClick={() => retry(result)} title="用相同音色与文本再生成一次"><RotateCcw size={14} />重新生成</button><button onClick={() => { if (result.voiceSnapshot?.id) chooseVoice(result.voiceSnapshot.id); setText(result.input.text); }}><Copy size={14} />复制配置</button><a href={result.audioUrl || "#"} download><ArrowDownToLine size={14} />下载</a></div></article>
      : <article key={result.id} className="version-card failed"><div className="version-copy"><span>{result.voiceSnapshot?.name || `版本 ${index + 1}`}</span><small>{new Date(result.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</small></div><p className="version-error" role="alert">{result.error || "生成失败"}</p><div className="version-actions"><button onClick={() => retry(result)}><RotateCcw size={14} />重试这次生成</button></div></article>)}</div>{!results.length && <div className="empty-result"><Mic2 size={24} /><strong>这里还很安静</strong><span>完成第一次生成后，版本会出现在这里。</span></div>}</aside></div>}

    {panel === "design" && <section className="creation-stage" role="tabpanel" id="studio-panel-design" aria-labelledby="studio-tab-design"><div className="creation-lead"><WandSparkles /><span className="eyebrow">设计音色</span><h2>描述你需要的声音</h2><p>描述声音本身，不要把混响、EQ 或压缩当成音色。</p></div><div className="design-builder large"><div className="field-grid three">{Object.entries({ age: "年龄", gender: "性别", texture: "声音质感", emotion: "气质", pace: "节奏", role: "角色" }).map(([key, label]) => <label key={key}>{label}<input value={design[key as keyof typeof design]} onChange={(e) => { setDesign((v) => ({ ...v, [key]: e.target.value })); setDesignPrompt(""); }} /></label>)}</div><label>最终音色描述<textarea className="prompt-area" value={composedPrompt} onChange={(e) => setDesignPrompt(e.target.value)} /></label>{/混响|回声|EQ|压缩/i.test(composedPrompt) && <p className="warning">请删除后期效果词，只保留声线、年龄、气质与节奏。</p>}<div className="design-footer"><p>保存的是音色配方，不是永久 Voice ID；即时试听每次都按当前描述重新生成。</p><div className="form-actions"><InlineAudioPreview disabled={!composedPrompt || /混响|回声|EQ|压缩/i.test(composedPrompt)} request={() => fetch("/api/voices/design/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description: composedPrompt }) })} /><button className="button primary" disabled={designSaving || designLocked || !composedPrompt || /混响|回声|EQ|压缩/i.test(composedPrompt)} onClick={saveDesign}><Save size={16} />{designSaving ? "正在保存" : designLocked ? "保存成功" : "保存到音色库"}</button></div></div></div></section>}
    {panel === "clone" && <section className="creation-stage" role="tabpanel" id="studio-panel-clone" aria-labelledby="studio-tab-clone"><div className="creation-lead clone"><Headphones /><span className="eyebrow">克隆音色</span><h2>从授权样本创建音色</h2><p>上传或录制 MP3 / WAV，平台会裁剪首尾静音并在本机保存。</p></div><ClonePanel onCreated={(id) => loadVoices(id)} /></section>}
    {designFeedback && <div className={`feedback-toast ${designFeedback.tone}`} role="status" aria-live="polite">{designFeedback.text}</div>}
    {comparison.length === 2 && <section className="compare-dock" aria-label="A/B 对比"><div><span className="eyebrow">A / B 对比</span><strong>让耳朵做最后的决定</strong></div>{comparison.map((item, index) => <label key={item.id}><b>{index ? "B" : "A"}</b><audio controls src={item.audioUrl || undefined} /></label>)}<button className="compare-close" onClick={() => setSelected([])} aria-label="关闭 A/B 对比" title="关闭对比"><X size={16} /></button></section>}
  </div>;
}
