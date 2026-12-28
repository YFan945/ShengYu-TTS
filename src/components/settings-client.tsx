"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AudioLines,
  Bell,
  Check,
  KeyRound,
  Keyboard,
  LoaderCircle,
  Monitor,
  MoonStar,
  Palette,
  RotateCcw,
  Sun,
  Type,
  X,
} from "lucide-react";
import { useAudioCompletion, type NotificationMode } from "@/components/audio-completion-provider";
import { MimoConsoleLink } from "@/components/mimo-console-link";

type CloseBehavior = "ask" | "exit" | "background";
type FontSize = "small" | "standard" | "large" | "extra-large";
type Theme = "iris" | "ocean" | "forest" | "amber";
type Appearance = "auto" | "light" | "dark";
type DefaultFormat = "wav" | "mp3";
type PlaybackSpeed = "0.75" | "1" | "1.25" | "1.5" | "2";

type Settings = {
  closeBehavior: CloseBehavior;
  notificationMode: NotificationMode;
  fontSize: FontSize;
  theme: Theme;
  appearance: Appearance;
  defaultFormat: DefaultFormat;
  defaultPauseMs: number;
  autoPlayOnGenerate: boolean;
  defaultPlaybackSpeed: PlaybackSpeed;
};
type Payload = { settings: Settings; connection: { apiKeyConfigured: boolean; apiBase: string } };
type HealthResult = { configured: boolean; reachable: boolean; models: string[]; message: string };

const defaults: Settings = {
  closeBehavior: "ask",
  notificationMode: "background",
  fontSize: "standard",
  theme: "iris",
  appearance: "auto",
  defaultFormat: "wav",
  defaultPauseMs: 300,
  autoPlayOnGenerate: true,
  defaultPlaybackSpeed: "1",
};

const notificationOptions: Array<{ value: NotificationMode; title: string; note: string }> = [
  { value: "background", title: "仅在后台运行时", note: "窗口最小化、隐藏到托盘或切换到其他应用时弹出系统完成通知" },
  { value: "always", title: "所有时候", note: "无论前台还是后台，每次音频生成完成均弹出系统通知与完成卡片" },
  { value: "never", title: "不通知", note: "关闭所有音频生成完成通知" },
];

const closeOptions: Array<{ value: CloseBehavior; title: string; note: string }> = [
  { value: "ask", title: "每次询问", note: "关闭窗口时再选择完全退出或后台运行" },
  { value: "exit", title: "完全退出", note: "停止本地服务和正在进行的后台活动" },
  { value: "background", title: "后台运行", note: "隐藏到系统托盘，任务和本地服务继续工作" },
];
const appearanceOptions: Array<{ value: Appearance; title: string; note: string; icon: typeof Sun }> = [
  { value: "auto", title: "跟随系统", note: "随系统深浅色自动切换", icon: Monitor },
  { value: "light", title: "浅色", note: "始终使用浅色界面", icon: Sun },
  { value: "dark", title: "深色", note: "始终使用深色界面", icon: MoonStar },
];
const fontOptions: Array<{ value: FontSize; title: string; sample: string }> = [
  { value: "small", title: "紧凑", sample: "14" },
  { value: "standard", title: "标准", sample: "16" },
  { value: "large", title: "舒展", sample: "18" },
  { value: "extra-large", title: "大号", sample: "20" },
];
const themeOptions: Array<{ value: Theme; title: string; color: string }> = [
  { value: "iris", title: "鸢尾紫", color: "#6c5ce7" },
  { value: "ocean", title: "海湾蓝", color: "#2563eb" },
  { value: "forest", title: "森林绿", color: "#0f766e" },
  { value: "amber", title: "琥珀金", color: "#c26d18" },
];
const pauseOptions = [
  { value: 0, label: "无停顿" },
  { value: 200, label: "200ms" },
  { value: 300, label: "300ms" },
  { value: 500, label: "500ms" },
  { value: 800, label: "800ms" },
  { value: 1200, label: "1200ms" },
];
const speedOptions: PlaybackSpeed[] = ["0.75", "1", "1.25", "1.5", "2"];

function broadcast(settings: Settings) {
  window.dispatchEvent(new CustomEvent("shengyu:settings", { detail: settings }));
}

function SettingsSkeleton() {
  return (
    <div className="settings-skeleton" aria-label="正在读取本机设置">
      {[0, 1, 2].map((item) => <div key={item}><i /><span /><span /></div>)}
    </div>
  );
}

export function SettingsClient() {
  const notifyAudioComplete = useAudioCompletion();
  const [settings, setSettings] = useState<Settings>(defaults);
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [apiBase, setApiBase] = useState("https://api.xiaomimimo.com/v1");
  const [savedApiBase, setSavedApiBase] = useState("https://api.xiaomimimo.com/v1");
  const [loading, setLoading] = useState(true);
  const [syncState, setSyncState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [statusText, setStatusText] = useState("");
  const [testing, setTesting] = useState(false);
  const [healthResult, setHealthResult] = useState<HealthResult | null>(null);
  const saveQueue = useRef(Promise.resolve());
  const hideTimer = useRef<number | null>(null);

  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("设置暂时无法读取");
        const body = await response.json() as Payload;
        const merged = { ...defaults, ...body.settings };
        setSettings(merged);
        setApiKeyConfigured(body.connection.apiKeyConfigured);
        setApiBase(body.connection.apiBase);
        setSavedApiBase(body.connection.apiBase);
        broadcast(merged);
      })
      .catch((error) => {
        setSyncState("error");
        setStatusText(error instanceof Error ? error.message : "设置暂时无法读取");
      })
      .finally(() => setLoading(false));
    return () => {
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    };
  }, []);

  const flashSaved = useCallback((label = "已自动保存") => {
    setSyncState("saved");
    setStatusText(label);
    if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      setSyncState("idle");
      setStatusText("");
    }, 2200);
  }, []);

  const persistPatch = useCallback((patch: Record<string, unknown>, savedLabel = "已自动保存") => {
    setSyncState("saving");
    setStatusText("正在保存…");
    const run = saveQueue.current.then(async () => {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "设置保存失败");
      const merged = { ...defaults, ...body.settings } as Settings;
      setSettings(merged);
      setApiKeyConfigured(body.connection.apiKeyConfigured);
      setSavedApiBase(body.connection.apiBase);
      setApiBase(body.connection.apiBase);
      broadcast(merged);
      flashSaved(savedLabel);
      return body as Payload;
    });
    saveQueue.current = run.then(() => undefined, () => undefined);
    return run.catch((error) => {
      setSyncState("error");
      setStatusText(error instanceof Error ? error.message : "设置保存失败");
      return null;
    });
  }, [flashSaved]);

  function updateSetting(next: Partial<Settings>) {
    if (next.notificationMode && next.notificationMode !== "never" && typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
      void Notification.requestPermission().catch(() => undefined);
    }
    setSettings((current) => {
      const value = { ...current, ...next };
      broadcast(value);
      return value;
    });
    void persistPatch(next);
  }

  async function saveConnectionFields() {
    const trimmedKey = apiKey.trim();
    const trimmedBase = apiBase.trim();
    if (!trimmedKey && trimmedBase === savedApiBase.trim()) return true;
    const result = await persistPatch(
      {
        apiBase: trimmedBase || savedApiBase,
        apiKey: trimmedKey || undefined,
      },
      trimmedKey ? "API Key 已保存" : "连接地址已保存",
    );
    if (result) {
      setApiKey("");
      setHealthResult(null);
      return true;
    }
    return false;
  }

  async function clearSavedKey() {
    const result = await persistPatch({ clearApiKey: true }, "已清除当前 API Key");
    if (result) {
      setApiKey("");
      setHealthResult(null);
    }
  }

  async function testConnection() {
    setTesting(true);
    try {
      const savedOk = await saveConnectionFields();
      if (!savedOk) return;
      const response = await fetch("/api/health/mimo", { cache: "no-store" });
      if (!response.ok) throw new Error("连接检查失败");
      setHealthResult(await response.json() as HealthResult);
    } catch (error) {
      setHealthResult({
        configured: apiKeyConfigured,
        reachable: false,
        models: [],
        message: error instanceof Error ? error.message : "连接检查失败",
      });
    } finally {
      setTesting(false);
    }
  }

  function resetVisuals() {
    updateSetting({ theme: "iris", fontSize: "standard", appearance: "auto" });
  }

  return (
    <div className="page-shell" aria-busy={loading}>
      <header className="page-topbar">
        <div className="page-topbar-title">
          <h1>设置</h1>
          <p>所有修改即时生效并自动保存在本机（不同步至云端）</p>
        </div>
        <div className="settings-topbar-right">
          {statusText && (
            <span className={`settings-status-hint ${syncState}`} role="status" aria-live="polite">
              {syncState === "saving" && <LoaderCircle size={13} className="spin" />}
              {syncState === "saved" && <Check size={13} />}
              {statusText}
            </span>
          )}
        </div>
      </header>

      <div className="page-scroll-body">
        <div className="collection-container settings-centered">
          {loading ? (
            <SettingsSkeleton />
          ) : (
            <div className="settings-sections">
              {/* Appearance & Theme */}
              <section className="settings-group-card">
                <header className="settings-group-head">
                  <div>
                    <h2><Palette size={15} /> 外观与主题</h2>
                    <p>点击即刻生效并自动保存。</p>
                  </div>
                  <button type="button" className="mini-btn" onClick={resetVisuals}><RotateCcw size={12} />恢复默认</button>
                </header>
                <div className="settings-group-body">
                  <div className="setting-row-block">
                    <div className="setting-subhead"><MoonStar size={14} /><strong>界面配色</strong></div>
                    <div className="appearance-choice-grid">
                      {appearanceOptions.map((option) => {
                        const active = settings.appearance === option.value;
                        return (
                          <button type="button" key={option.value} className={active ? "appearance-choice active" : "appearance-choice"} aria-pressed={active} onClick={() => updateSetting({ appearance: option.value })}>
                            <option.icon size={15} />
                            <span><strong>{option.title}</strong><small>{option.note}</small></span>
                            {active && <Check size={14} className="choice-check" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="setting-row-block">
                    <div className="setting-subhead"><Palette size={14} /><strong>主强调色</strong></div>
                    <div className="theme-choice-grid">
                      {themeOptions.map((option) => {
                        const active = settings.theme === option.value;
                        return (
                          <button type="button" key={option.value} className={active ? "theme-choice active" : "theme-choice"} aria-pressed={active} onClick={() => updateSetting({ theme: option.value })}>
                            <i className="theme-dot" style={{ background: option.color }} />
                            <strong>{option.title}</strong>
                            {active && <Check size={13} className="theme-check-inline" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="setting-row-block">
                    <div className="setting-subhead"><Type size={14} /><strong>界面字号</strong></div>
                    <div className="font-choice-grid">
                      {fontOptions.map((option) => {
                        const active = settings.fontSize === option.value;
                        return (
                          <button type="button" key={option.value} className={active ? "font-choice active" : "font-choice"} aria-pressed={active} onClick={() => updateSetting({ fontSize: option.value })}>
                            <span>{option.sample}<i>px</i></span>
                            <small>{option.title}</small>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>

              {/* Studio & Audio Preferences */}
              <section className="settings-group-card">
                <header className="settings-group-head">
                  <div>
                    <h2><AudioLines size={15} /> 创作与音频偏好</h2>
                    <p>新建项目或打开创作台时自动采用这些默认配置。</p>
                  </div>
                </header>
                <div className="settings-group-body">
                  <div className="setting-row-block">
                    <div className="setting-subhead"><strong>默认导出格式</strong></div>
                    <div className="format-grid">
                      <button
                        type="button"
                        className={settings.defaultFormat === "wav" ? "format-card active" : "format-card"}
                        aria-pressed={settings.defaultFormat === "wav"}
                        onClick={() => updateSetting({ defaultFormat: "wav" })}
                      >
                        <strong>WAV 无损</strong>
                        <small>母带级 · 24kHz</small>
                      </button>
                      <button
                        type="button"
                        className={settings.defaultFormat === "mp3" ? "format-card active" : "format-card"}
                        aria-pressed={settings.defaultFormat === "mp3"}
                        onClick={() => updateSetting({ defaultFormat: "mp3" })}
                      >
                        <strong>MP3 轻量</strong>
                        <small>体积更小，便于分享</small>
                      </button>
                    </div>
                  </div>

                  <div className="setting-row-block">
                    <div className="setting-subhead"><strong>多段脚本默认段间停顿</strong></div>
                    <div className="preset-chip-list">
                      {pauseOptions.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          className={settings.defaultPauseMs === opt.value ? "preset-chip active" : "preset-chip"}
                          aria-pressed={settings.defaultPauseMs === opt.value}
                          onClick={() => updateSetting({ defaultPauseMs: opt.value })}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="setting-row-block">
                    <div className="setting-subhead"><strong>播放栏默认倍速</strong></div>
                    <div className="preset-chip-list">
                      {speedOptions.map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          className={settings.defaultPlaybackSpeed === sp ? "preset-chip active" : "preset-chip"}
                          aria-pressed={settings.defaultPlaybackSpeed === sp}
                          onClick={() => updateSetting({ defaultPlaybackSpeed: sp })}
                        >
                          {sp}×
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="setting-toggle-row">
                    <div>
                      <strong>生成完成后自动播放</strong>
                      <small>单段音频合成完毕后自动在底部播放栏开始试听</small>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.autoPlayOnGenerate}
                      className={settings.autoPlayOnGenerate ? "toggle-switch on" : "toggle-switch"}
                      onClick={() => updateSetting({ autoPlayOnGenerate: !settings.autoPlayOnGenerate })}
                    >
                      <i />
                    </button>
                  </div>
                </div>
              </section>

              {/* Model API Connection */}
              <section className="settings-group-card">
                <header className="settings-group-head">
                  <div>
                    <h2><KeyRound size={15} /> 模型服务连接</h2>
                    <p>输入完成失焦或按回车后自动保存；已有 Key 不会明文回显。</p>
                  </div>
                  <div className={apiKeyConfigured ? "connection-state connected" : "connection-state"}>
                    <i />{apiKeyConfigured ? "API Key 已配置" : "尚未配置 Key"}
                  </div>
                </header>
                <div className="settings-group-body connection-form">
                  <div className="connection-fields">
                    <label className="studio-field">
                      <span>API Key</span>
                      <input
                        type="password"
                        autoComplete="off"
                        value={apiKey}
                        onChange={(event) => setApiKey(event.target.value)}
                        onBlur={() => void saveConnectionFields()}
                        onKeyDown={(event) => { if (event.key === "Enter") { event.currentTarget.blur(); } }}
                        placeholder={apiKeyConfigured ? "输入新 Key 并回车可替换" : "输入 API Key 并回车保存"}
                      />
                    </label>
                    <label className="studio-field">
                      <span>API Base URL</span>
                      <input
                        value={apiBase}
                        onChange={(event) => setApiBase(event.target.value)}
                        onBlur={() => void saveConnectionFields()}
                        onKeyDown={(event) => { if (event.key === "Enter") { event.currentTarget.blur(); } }}
                        spellCheck={false}
                      />
                    </label>
                  </div>
                  {healthResult && (
                    <div className={`connection-probe ${healthResult.reachable ? "ok" : "fail"}`} role="status">
                      <strong>{healthResult.message}</strong>
                      {healthResult.models.length > 0 && (
                        <span className="connection-models">{healthResult.models.map((m) => <em key={m}>{m}</em>)}</span>
                      )}
                    </div>
                  )}
                  <div className="connection-status-row">
                    <div className="connection-key-help">
                      <MimoConsoleLink />
                      {apiKeyConfigured && (
                        <button
                          className="clear-key"
                          type="button"
                          onClick={() => void clearSavedKey()}
                        >
                          <X size={14} />
                          清除当前 Key
                        </button>
                      )}
                    </div>
                    <button type="button" className="button ghost compact-btn" onClick={() => void testConnection()} disabled={testing}>
                      {testing ? <LoaderCircle size={14} className="spin" /> : <Activity size={14} />}
                      {testing ? "正在测试…" : "测试当前连接"}
                    </button>
                  </div>
                </div>
              </section>

              {/* Task Completion Notifications */}
              <section className="settings-group-card">
                <header className="settings-group-head">
                  <div>
                    <h2><Bell size={15} /> 任务完成通知</h2>
                    <p>每次音频合成、试听或拼接完成后，像任务完成通知一样提醒你。</p>
                  </div>
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => {
                      if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
                        void Notification.requestPermission().finally(() => {
                          notifyAudioComplete("音频生成完成", "这是一条测试通知，点击系统通知可快速回到声屿。", { force: true });
                        });
                      } else {
                        notifyAudioComplete("音频生成完成", "这是一条测试通知，点击系统通知可快速回到声屿。", { force: true });
                      }
                    }}
                  >
                    <Bell size={12} />发送测试通知
                  </button>
                </header>
                <div className="setting-radio-list">
                  {notificationOptions.map((option) => {
                    const active = settings.notificationMode === option.value;
                    return (
                      <button
                        type="button"
                        key={option.value}
                        className={active ? "setting-radio active" : "setting-radio"}
                        aria-pressed={active}
                        onClick={() => updateSetting({ notificationMode: option.value })}
                      >
                        <span><strong>{option.title}</strong><small>{option.note}</small></span>
                        <i>{active ? <Check size={13} /> : null}</i>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Desktop Close Behavior */}
              <section className="settings-group-card settings-section-close-window">
                <header className="settings-group-head">
                  <div>
                    <h2><MoonStar size={15} /> 关闭窗口行为</h2>
                    <p>决定桌面端点击关闭按钮后，应用如何继续运行。</p>
                  </div>
                </header>
                <div className="setting-radio-list">
                  {closeOptions.map((option) => {
                    const active = settings.closeBehavior === option.value;
                    return (
                      <button type="button" key={option.value} className={active ? "setting-radio active" : "setting-radio"} aria-pressed={active} onClick={() => updateSetting({ closeBehavior: option.value })}>
                        <span><strong>{option.title}</strong><small>{option.note}</small></span>
                        <i>{active ? <Check size={13} /> : null}</i>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Keyboard Shortcuts */}
              <section className="settings-group-card">
                <header className="settings-group-head">
                  <div>
                    <h2><Keyboard size={15} /> 快捷键速览</h2>
                    <p>在任意页面或创作台中使用键盘提高效率。</p>
                  </div>
                </header>
                <div className="shortcut-list">
                  <div className="shortcut-row">
                    <span>打开设置页面</span>
                    <kbd>Ctrl + ,</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>快速合成当前单段文本</span>
                    <kbd>Ctrl + Enter</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>音频波形进度条快退 / 快进 3 秒</span>
                    <kbd>← / →</kbd>
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
