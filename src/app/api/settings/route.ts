import { localApi, readApiJson } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { z } from "zod";
import { publicConnectionSettings, readAppSettings, settingsSchema, updateMimoConfiguration, writeAppSettings } from "@/lib/app-settings";
import { normalizeMimoBase } from "@/lib/mimo-base";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = settingsSchema.partial().extend({
  apiKey: z.string().trim().max(1024).refine((value) => !/[^\x21-\x7e]|["'#$\\]/.test(value), "API Key 格式无效").optional(),
  clearApiKey: z.boolean().optional(),
  apiBase: z.string().max(2048).transform((value, context) => {
    try { return normalizeMimoBase(value); }
    catch {
      context.addIssue({ code: "custom", message: "API Base URL 必须是无凭据、查询参数或片段的 HTTPS 地址" });
      return z.NEVER;
    }
  }).optional(),
});

export const GET = localApi(async function GET() {
  return NextResponse.json({ settings: await readAppSettings(), connection: publicConnectionSettings() });
});

export const PATCH = localApi(async function PATCH(request: Request) {
  const parsed = updateSchema.safeParse(await readApiJson(request));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "设置内容无效" }, { status: 400 });
  const { apiKey, clearApiKey, apiBase, ...partialSettings } = parsed.data;
  const currentConnection = publicConnectionSettings();
  if (apiKey !== undefined || clearApiKey || apiBase !== undefined) {
    await updateMimoConfiguration({
      apiKey,
      clearApiKey,
      apiBase: apiBase ?? currentConnection.apiBase,
    });
  }
  const currentSettings = await readAppSettings();
  const nextSettings = settingsSchema.parse({ ...currentSettings, ...partialSettings });
  await writeAppSettings(nextSettings);
  return NextResponse.json({ settings: nextSettings, connection: publicConnectionSettings() });
});
