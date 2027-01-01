import "server-only";

import { execFile } from "node:child_process";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { DEFAULT_MIMO_BASE, normalizeMimoBase } from "@/lib/mimo-base";

const execFileAsync = promisify(execFile);

export const settingsSchema = z.object({
  closeBehavior: z.enum(["ask", "exit", "background"]).default("ask"),
  notificationMode: z.enum(["background", "never", "always"]).default("background"),
  fontSize: z.enum(["small", "standard", "large", "extra-large"]).default("standard"),
  theme: z.enum(["iris", "ocean", "forest", "amber"]).default("iris"),
  appearance: z.enum(["auto", "light", "dark"]).default("auto"),
  defaultFormat: z.enum(["wav", "mp3"]).default("wav"),
  defaultPauseMs: z.number().int().min(0).max(3000).default(300),
  autoPlayOnGenerate: z.boolean().default(true),
  defaultPlaybackSpeed: z.enum(["0.75", "1", "1.25", "1.5", "2"]).default("1"),
});

export type AppSettings = z.infer<typeof settingsSchema>;
export const DEFAULT_SETTINGS: AppSettings = {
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

const SETTINGS_ROOT = resolve(/*turbopackIgnore: true*/ process.env.SHENGYU_USER_DATA_DIR || process.cwd());
const SETTINGS_FILE = join(SETTINGS_ROOT, "app-settings.json");
const ENV_FILE = join(SETTINGS_ROOT, ".env.local");

export async function readAppSettings(): Promise<AppSettings> {
  try {
    return settingsSchema.parse(JSON.parse(await readFile(/*turbopackIgnore: true*/ SETTINGS_FILE, "utf8")));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

async function restrictSecretFilePermissions(file: string) {
  if (process.platform !== "win32") return;
  try {
    const { username } = userInfo();
    if (!username) return;
    const principal = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${username}` : username;
    await execFileAsync(
      "icacls",
      [file, "/inheritance:r", "/grant:r", `${principal}:(R,W)`, "*S-1-5-18:(F)", "*S-1-5-32-544:(F)"],
      { windowsHide: true, timeout: 5000 },
    );
  } catch {
    // 非 NTFS 磁盘或受限环境下不阻断配置保存。
  }
}

async function atomicWrite(file: string, value: string, restrictWindowsAcl = false) {
  await mkdir(dirname(file), { recursive: true });
  const temporary = file + "." + crypto.randomUUID() + ".tmp";
  try {
    await writeFile(temporary, value, { encoding: "utf8", flag: "wx", mode: 0o600 });
    if (restrictWindowsAcl) await restrictSecretFilePermissions(temporary);
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

let settingsWrite = Promise.resolve();

export async function writeAppSettings(settings: AppSettings): Promise<void> {
  await atomicWrite(SETTINGS_FILE, JSON.stringify(settings, null, 2) + "\n");
}

export function updateAppSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  const save = settingsWrite.then(async () => {
    const current = await readAppSettings();
    const next = settingsSchema.parse({ ...current, ...partial });
    await writeAppSettings(next);
    return next;
  });
  settingsWrite = save.then(() => undefined, () => undefined);
  return save;
}

function updateEnvText(source: string, values: Record<string, string>): string {
  const lines = source.split(/\r?\n/).filter((line) => {
    const match = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=/.exec(line);
    return !match || !Object.hasOwn(values, match[1]);
  });
  while (lines.at(-1) === "") lines.pop();
  for (const [key, value] of Object.entries(values)) {
    if (!/^[A-Z0-9_]+$/.test(key) || /[\r\n\0]/.test(value)) {
      throw new Error("配置值包含非法换行或控制字符");
    }
    lines.push(key + "=" + value);
  }
  return lines.join("\r\n") + "\r\n";
}

let configurationWrite = Promise.resolve();

export function updateMimoConfiguration(input: { apiKey?: string; clearApiKey?: boolean; apiBase: string }): Promise<void> {
  const save = configurationWrite.then(async () => {
    let source = "";
    try { source = await readFile(/*turbopackIgnore: true*/ ENV_FILE, "utf8"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }

    const apiKey = input.clearApiKey ? "" : input.apiKey?.trim() || undefined;
    const values: Record<string, string> = { MIMO_API_BASE: input.apiBase };
    if (apiKey !== undefined) values.MIMO_API_KEY = apiKey;
    await atomicWrite(ENV_FILE, updateEnvText(source, values), true);

    process.env.MIMO_API_BASE = input.apiBase;
    if (input.clearApiKey) delete process.env.MIMO_API_KEY;
    else if (apiKey) process.env.MIMO_API_KEY = apiKey;
  });
  configurationWrite = save.catch(() => undefined);
  return save;
}

export function publicConnectionSettings() {
  let apiBase = DEFAULT_MIMO_BASE;
  try { apiBase = normalizeMimoBase(process.env.MIMO_API_BASE || DEFAULT_MIMO_BASE); }
  catch { /* Invalid legacy configuration is replaced only when the user saves. */ }
  return { apiKeyConfigured: Boolean(process.env.MIMO_API_KEY), apiBase };
}
