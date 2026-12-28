"use client";

import { useEffect, useState } from "react";
import { Activity, Check, KeyRound, LoaderCircle, Monitor, MonitorCog, MoonStar, Palette, RotateCcw, Save, Sun, Type, X } from "lucide-react";

import { MimoConsoleLink } from "@/components/mimo-console-link";

type CloseBehavior = "ask" | "exit" | "background";
type FontSize = "small" | "standard" | "large" | "extra-large";
type Theme = "iris" | "ocean" | "forest" | "amber";
type Appearance = "auto" | "light" | "dark";
type Settings = { closeBehavior: CloseBehavior; fontSize: FontSize; theme: Theme; appearance: Appearance };
type Payload = { settings: Settings; connection: { apiKeyConfigured: boolean; apiBase: string } };
type HealthResult = { configured: boolean; reachable: boolean; models: string[]; message: string };

const defaults: Settings = { closeBehavior: "ask", fontSize: "standard", theme: "iris", appearance: "auto" };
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
const themeOptions: Array<{ value: Theme; title: string; colors: string[] }> = [
  { value: "iris", title: "鸢尾紫", colors: ["#6c5ce7", "#4e7fc6", "#3d927c"] },
  { value: "ocean", title: "海湾蓝", colors: ["#2879d7", "#45a4c7", "#5d69d8"] },
  { value: "forest", title: "森林绿", colors: ["#278368", "#6b9b55", "#4478a8"] },
  { value: "amber", title: "琥珀金", colors: ["#c47724", "#d39c32", "#5278b8"] },
];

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
  const [settings, setSettings] = useState<Settings>(defaults);
  const [savedSettings, setSavedSettings] = useState<Settings>(defaults);
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [apiBase, setApiBase] = useState("https://api.xiaomimimo.com/v1");
  const [savedApiBase, setSavedApiBase] = useState("https://api.xiaomimimo.com/v1");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [healthResult, setHealthResult] = useState<HealthResult | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error("设置暂时无法读取");
      const body = await response.json() as Payload;
      setSettings(body.settings);
      setSavedSettings(body.settings);
      setApiKeyConfigured(body.connection.apiKeyConfigured);
      setApiBase(body.connection.apiBase);
      setSavedApiBase(body.connection.apiBase);
      broadcast(body.settings);
    }).catch((error) => setMessage(error instanceof Error ? error.message : "设置暂时无法读取")).finally(() => setLoading(false));
  }, []);

  const hasUnsavedChanges =
    !loading && (
      settings.closeBehavior !== savedSettings.closeBehavior ||
      settings.fontSize !== savedSettings.fontSize ||
      settings.theme !== savedSettings.theme ||
      settings.appearance !== savedSettings.appearance ||
      apiBase.trim() !== savedApiBase.trim() ||
      Boolean(apiKey.trim()) ||
      clearApiKey
    );

  function change(next: Partial<Settings>) {
    setSettings((current) => {
      const value = { ...current, ...next };
      broadcast(value);
      return value;
    });
  }

  async function testConnection() {
    setTesting(true);
    try {
      const response = await fetch("/api/health/mimo", { cache: "no-store" });
      if (!response.ok) throw new Error("连接检查失败");
      setHealthResult(await response.json() as HealthResult);
    } catch (error) {
      setHealthResult({ configured: apiKeyConfigured, reachable: false, models: [], message: error instanceof Error ? error.message : "连接检查失败" });
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...settings, apiBase, apiKey: apiKey || undefined, clearApiKey }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "设置保存失败");
      setSavedSettings(body.settings);
      setApiKeyConfigured(body.connection.apiKeyConfigured);
      setSavedApiBase(body.connection.apiBase);
      setApiBase(body.connection.apiBase);
      setApiKey("");
      setClearApiKey(false);
      setHealthResult(null);
      broadcast(body.settings);
      setMessage("设置已保存并立即生效");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "设置保存失败");
    } finally {
      setSaving(false);
    }
  }

  function resetVisuals() {
    change({ theme: "iris", fontSize: "standard", appearance: "auto" });
  }

  return (
    <div className="collection-page settings-page" aria-busy={loading}>
      <header className="settings-header">
        <div>
          <span className="eyebrow">应用偏好</span>
          <h1>设置</h1>
          <p>调整工作室的运行方式、显示效果和模型连接。</p>
        </div>
        <div className="settings-header-actions">
          <div className="settings-local-note"><MonitorCog size={17} /><span><strong>本机设置</strong><small>数据不会同步到云端</small></span></div>
          <button className="button primary settings-header-save" type="button" aria-label="保存设置" onClick={save} disabled={loading || saving}><Save size={17} /><span>{saving ? "正在保存" : hasUnsavedChanges ? "保存更改" : "保存设置"}</span></button>
          <p role="status" aria-live="polite">{loading ? "正在读取本机设置" : message || (hasUnsavedChanges ? "有尚未保存的更改" : "")}</p>
        </div>
      </header>

      {loading ? <SettingsSkeleton /> : (
        <div className="settings-sections">
          <section className="settings-section settings-section-close-window">
            <div className="settings-section-lead">
              <span className="settings-section-icon"><MoonStar /></span>
              <div><h2>关闭窗口</h2><p>决定点击关闭按钮后，应用如何继续运行。</p></div>
            </div>
            <div className="setting-radio-list">
              {closeOptions.map((option) => {
                const active = settings.closeBehavior === option.value;
                return (
                  <button type="button" key={option.value} className={active ? "setting-radio active" : "setting-radio"} aria-pressed={active} onClick={() => change({ closeBehavior: option.value })}>
                    <span><strong>{option.title}</strong><small>{option.note}</small></span>
                    <i>{active ? <Check size={15} /> : null}</i>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="settings-section">
            <div className="settings-section-lead">
              <span className="settings-section-icon"><Palette /></span>
              <div><h2>外观</h2><p>选项会即时预览，保存后应用到所有页面。</p></div>
            </div>
            <div className="visual-controls">
              <div className="setting-control-group">
                <div className="setting-subhead"><MoonStar size={16} /><strong>界面配色</strong><small>当前 {appearanceOptions.find((option) => option.value === settings.appearance)?.title}</small></div>
                <div className="appearance-choice-grid">
                  {appearanceOptions.map((option) => {
                    const active = settings.appearance === option.value;
                    return <button type="button" key={option.value} className={active ? "appearance-choice active" : "appearance-choice"} aria-pressed={active} onClick={() => change({ appearance: option.value })}><option.icon size={16} /><span><strong>{option.title}</strong><small>{option.note}</small></span>{active && <Check size={15} className="choice-check" />}</button>;
                  })}
                </div>
              </div>
              <div className="setting-control-group">
                <div className="setting-subhead"><Type size={16} /><strong>界面字号</strong><small>当前 {fontOptions.find((option) => option.value === settings.fontSize)?.title}</small></div>
                <div className="font-choice-grid">
                  {fontOptions.map((option) => {
                    const active = settings.fontSize === option.value;
                    return <button type="button" key={option.value} className={active ? "font-choice active" : "font-choice"} aria-pressed={active} onClick={() => change({ fontSize: option.value })}><span>{option.sample}<i>px</i></span><small>{option.title}</small></button>;
                  })}
                </div>
              </div>
              <div className="setting-control-group">
                <div className="setting-subhead"><Palette size={16} /><strong>主题颜色</strong><button type="button" onClick={resetVisuals}><RotateCcw size={14} />恢复默认</button></div>
                <div className="theme-choice-grid">
                  {themeOptions.map((option) => {
                    const active = settings.theme === option.value;
                    return (
                      <button type="button" key={option.value} className={active ? "theme-choice active" : "theme-choice"} aria-pressed={active} onClick={() => change({ theme: option.value })}>
                        <span className="theme-ribbon">{option.colors.map((color) => <i key={color} style={{ background: color }} />)}</span>
                        <strong>{option.title}</strong>
                        <span className="theme-check">{active ? <Check size={14} /> : null}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          <section className="settings-section">
            <div className="settings-section-lead">
              <span className="settings-section-icon"><KeyRound /></span>
              <div><h2>MiMo 连接</h2><p>访问凭据只写入本机配置，已有 Key 不会回显。</p></div>
            </div>
            <div className="connection-form">
              <div className="connection-status-row">
                <div className={apiKeyConfigured ? "connection-state connected" : "connection-state"}><i />{apiKeyConfigured ? "API Key 已配置" : "尚未配置 API Key"}</div>
                <button type="button" className="button ghost connection-test-btn" onClick={() => void testConnection()} disabled={testing || saving}>{testing ? <LoaderCircle size={15} className="spin" /> : <Activity size={15} />}{testing ? "正在测试…" : "测试当前连接"}</button>
              </div>
              {healthResult && (
                <div className={`connection-probe ${healthResult.reachable ? "ok" : "fail"}`} role="status">
                  <strong>{healthResult.message}</strong>
                  {healthResult.models.length > 0 && <span className="connection-models">{healthResult.models.map((m) => <em key={m}>{m}</em>)}</span>}
                </div>
              )}
              <div className="connection-fields">
                <label>MiMo API Key<input type="password" autoComplete="off" value={apiKey} onChange={(event) => { setApiKey(event.target.value); setClearApiKey(false); }} placeholder={apiKeyConfigured ? "输入新 Key 可替换当前配置" : "输入 MIMO_API_KEY"} /></label>
                <label>API Base URL<input value={apiBase} onChange={(event) => setApiBase(event.target.value)} spellCheck={false} /></label>
              </div>
              <div className="connection-key-help">
                <MimoConsoleLink />
                <span>登录创建密钥后，回到这里粘贴并保存。</span>
              </div>
              {apiKeyConfigured && <button className={clearApiKey ? "clear-key active" : "clear-key"} type="button" aria-pressed={clearApiKey} onClick={() => { setClearApiKey((value) => !value); setApiKey(""); }}>{clearApiKey ? <Check size={15} /> : <X size={15} />}{clearApiKey ? "保存后清除当前 Key" : "清除当前 Key"}</button>}
            </div>
          </section>
        </div>
      )}

    </div>
  );
}
