"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, FileAudio, Mic, Square, Upload, X } from "lucide-react";
import { AudioPlayer } from "@/components/audio-player";
import { encodeWav, normalizeAudioFile } from "@/lib/browser-audio";
import { InlineAudioPreview } from "@/components/inline-audio-preview";

export function ClonePanel({ onCreated }: { onCreated: (id?: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [sampleUrl, setSampleUrl] = useState("");
  const [duration, setDuration] = useState(0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [previewText, setPreviewText] = useState("你好，这里是声屿。愿这段声音，为你的故事带来恰到好处的温度。");
  const [consent, setConsent] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saveLocked, setSaveLocked] = useState(false);
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState<{ tone: "success" | "warning"; text: string } | null>(null);
  const recorderRef = useRef<{ stream: MediaStream; context: AudioContext; processor: ScriptProcessorNode; chunks: Float32Array[] } | null>(null);
  const saveGuardRef = useRef(false);

  // 样本试听地址的生命周期跟着文件走，卸载时释放，避免每次渲染泄漏 Object URL。
  useEffect(() => {
    if (!file) { setSampleUrl(""); return; }
    const url = URL.createObjectURL(file);
    setSampleUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setRecordSeconds((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  // 切换标签页或离开页面时释放麦克风与 AudioContext，避免后台持续占麦。
  useEffect(() => () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorder.processor.disconnect();
    recorder.stream.getTracks().forEach((track) => track.stop());
    void recorder.context.close().catch(() => undefined);
    recorderRef.current = null;
  }, []);

  async function prepare(selected: File) {
    setMessage("正在分析并裁剪首尾静音…");
    try {
      const normalized = await normalizeAudioFile(selected);
      if (Math.ceil(normalized.file.size / 3) * 4 > 10 * 1024 * 1024) throw new Error("处理后的 Base64 仍超过 10 MB，请缩短样本");
      setFile(normalized.file); setDuration(normalized.duration); setMessage("样本已就绪");
      if (!name) setName(selected.name.replace(/\.[^.]+$/, ""));
    } catch (error) { setMessage(error instanceof Error ? error.message : "无法解析音频"); }
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const context = new AudioContext();
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      const chunks: Float32Array[] = [];
      processor.onaudioprocess = (event) => chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
      source.connect(processor); processor.connect(context.destination);
      recorderRef.current = { stream, context, processor, chunks };
      setRecording(true); setRecordSeconds(0); setMessage("正在录音，请保持环境安静");
    } catch (error) {
      const denied = error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError");
      setMessage(denied ? "麦克风权限被拒绝，请在浏览器地址栏允许麦克风后重试。" : "无法启动录音，请检查麦克风设备是否可用。");
    }
  }

  async function teardownRecording(): Promise<{ chunks: Float32Array[]; sampleRate: number } | null> {
    const recorder = recorderRef.current;
    if (!recorder) return null;
    recorder.processor.disconnect(); recorder.stream.getTracks().forEach((track) => track.stop());
    const { chunks, context } = recorder;
    const sampleRate = context.sampleRate;
    await context.close(); recorderRef.current = null;
    setRecording(false); setRecordSeconds(0);
    return { chunks, sampleRate };
  }

  async function stopRecording() {
    const captured = await teardownRecording();
    if (!captured) return;
    const length = captured.chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const joined = new Float32Array(length); let offset = 0;
    captured.chunks.forEach((chunk) => { joined.set(chunk, offset); offset += chunk.length; });
    const blob = encodeWav([joined], captured.sampleRate);
    await prepare(new File([blob], `我的录音-${Date.now()}.wav`, { type: "audio/wav" }));
  }

  async function cancelRecording() {
    await teardownRecording();
    setMessage("录音已取消，样本未保存。");
  }

  function showFeedback(next: { tone: "success" | "warning"; text: string }) {
    setFeedback(next);
    window.setTimeout(() => setFeedback((current) => current?.text === next.text ? null : current), 3200);
  }

  async function submit() {
    if (saveGuardRef.current || busy || saveLocked) return;
    if (!file || !name || !consent) { setMessage("请准备样本、填写名称并确认授权"); return; }
    saveGuardRef.current = true;
    setBusy(true); setMessage("正在保存音色样本…");
    try {
      const form = new FormData();
      form.set("file", file); form.set("name", name); form.set("description", description); form.set("previewText", previewText); form.set("consent", "true");
      const response = await fetch("/api/voices/clone", { method: "POST", body: form });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const text = body.error || "克隆音色保存失败，请检查后重试。";
        setMessage(text); showFeedback({ tone: "warning", text });
        return;
      }
      setSaveLocked(true);
      window.setTimeout(() => setSaveLocked(false), 1000);
      setMessage("克隆音色已成功保存");
      showFeedback({ tone: "success", text: "克隆音色已成功保存到音色库。" });
      setFile(null); setName(""); setDescription(""); setConsent(false); onCreated(body.id);
    } catch {
      const text = "克隆音色保存失败，请检查网络后重试。";
      setMessage(text); showFeedback({ tone: "warning", text });
    } finally {
      saveGuardRef.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="clone-builder" aria-labelledby="clone-title">
      <div className="section-heading"><div><span className="eyebrow">声音样本</span><h3 id="clone-title">创建克隆音色</h3></div><FileAudio size={21} /></div>
      <div className="clone-actions">
        <label className="upload-button"><Upload size={17} />上传 MP3 / WAV<input type="file" accept="audio/mpeg,audio/mp3,audio/wav" onChange={(event) => { const selected = event.target.files?.[0]; event.target.value = ""; if (selected) void prepare(selected); }} /></label>
        <button type="button" className={recording ? "record-button recording" : "record-button"} onClick={recording ? stopRecording : startRecording}>
          {recording ? <Square size={16} /> : <Mic size={17} />}{recording ? "停止录音" : "直接录音"}
        </button>
        {recording && <><span className="record-timer" role="timer" aria-label="录音时长">{Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, "0")}</span><button type="button" className="record-cancel" onClick={cancelRecording}><X size={14} />取消录音</button></>}
      </div>
      {file && <div className="sample-preview"><CheckCircle2 size={18} /><div><strong>{file.name}</strong><span>{duration.toFixed(1)} 秒 · {(file.size / 1024 / 1024).toFixed(2)} MB · 已裁剪静音</span></div>{sampleUrl && <AudioPlayer compact src={sampleUrl} label="样本试听" />}</div>}
      <div className="field-grid two"><label>音色名称<input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：我的旁白声" /></label><label>使用备注<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="适合纪录片与长文朗读" /></label></div>
      <label className="clone-preview-text">试听文案<input value={previewText} onChange={(e) => setPreviewText(e.target.value)} /></label>
      <label className="consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>我确认已获得声音本人明确授权，并仅将样本用于合法用途。</span></label>
      <div className="form-footer"><span className="helper-text" role="status">{message}</span><div className="form-actions"><InlineAudioPreview cacheKey={`${file?.name || ""}:${file?.size || 0}:${file?.lastModified || 0}:${previewText}`} disabled={!file || !consent || !previewText.trim() || busy} request={(signal) => { const form = new FormData(); if (file) form.set("file", file); form.set("text", previewText); form.set("consent", String(consent)); return fetch("/api/voices/clone/preview", { method: "POST", body: form, signal }); }} /><button className="button secondary" type="button" disabled={busy || saveLocked} onClick={submit}>{busy ? "正在保存" : saveLocked ? "保存成功" : "保存到音色库"}</button></div></div>
      {feedback && <div className={`feedback-toast ${feedback.tone}`} role="status" aria-live="polite">{feedback.text}</div>}
    </section>
  );
}
