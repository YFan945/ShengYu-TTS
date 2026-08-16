import "server-only";

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";

export const settingsSchema = z.object({
  closeBehavior: z.enum(["ask", "exit", "background"]).default("ask"),
  fontSize: z.enum(["small", "standard", "large", "extra-large"]).default("standard"),
  theme: z.enum(["iris", "ocean", "forest", "amber"]).default("iris"),
  appearance: z.enum(["auto", "light", "dark"]).default("auto"),
});

export type AppSettings = z.infer<typeof settingsSchema>;
export const DEFAULT_SETTINGS: AppSettings = { closeBehavior: "ask", fontSize: "standard", theme: "iris", appearance: "auto" };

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

export async function writeAppSettings(settings: AppSettings): Promise<void> {
  await mkdir(dirname(SETTINGS_FILE), { recursive: true });
  const temporary = `${SETTINGS_FILE}.tmp`;
  await writeFile(temporary, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
  await rename(temporary, SETTINGS_FILE);
}

function updateEnvText(source: string, values: Record<string, string>): string {
  const remaining = new Map(Object.entries(values));
  const lines = source.split(/\r?\n/).filter((line, index, all) => index < all.length - 1 || line.length > 0).map((line) => {
    const match = /^([A-Z0-9_]+)=/.exec(line);
    if (!match || !remaining.has(match[1])) return line;
    const value = remaining.get(match[1]) || "";
    remaining.delete(match[1]);
    return `${match[1]}=${value}`;
  });
  for (const [key, value] of remaining) lines.push(`${key}=${value}`);
  return `${lines.join("\r\n")}\r\n`;
}

export async function updateMimoConfiguration(input: { apiKey?: string; clearApiKey?: boolean; apiBase: string }): Promise<void> {
  let source = "";
  try { source = await readFile(/*turbopackIgnore: true*/ ENV_FILE, "utf8"); } catch { /* 首次配置时文件尚不存在。 */ }
  const apiKey = input.clearApiKey ? "" : input.apiKey?.trim();
  const values: Record<string, string> = { MIMO_API_BASE: input.apiBase };
  if (apiKey !== undefined) values.MIMO_API_KEY = apiKey;
  await mkdir(dirname(ENV_FILE), { recursive: true });
  await writeFile(ENV_FILE, updateEnvText(source, values), "utf8");
  process.env.MIMO_API_BASE = input.apiBase;
  if (input.clearApiKey) delete process.env.MIMO_API_KEY;
  else if (apiKey) process.env.MIMO_API_KEY = apiKey;
}

export function publicConnectionSettings() {
  return {
    apiKeyConfigured: Boolean(process.env.MIMO_API_KEY),
    apiBase: process.env.MIMO_API_BASE || "https://api.xiaomimimo.com/v1",
  };
}
