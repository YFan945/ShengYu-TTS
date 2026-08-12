import { NextResponse } from "next/server";
import { z } from "zod";
import { publicConnectionSettings, readAppSettings, settingsSchema, updateMimoConfiguration, writeAppSettings } from "@/lib/app-settings";
import { isTrustedSameOriginRequest } from "@/lib/request-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = settingsSchema.extend({
  apiKey: z.string().max(1024).refine((value) => !/[\r\n]/.test(value), "API Key 格式无效").optional(),
  clearApiKey: z.boolean().optional(),
  apiBase: z.string().trim().url().refine((value) => /^https?:\/\//i.test(value), "仅支持 HTTP 或 HTTPS 地址"),
});

export async function GET() {
  return NextResponse.json({ settings: await readAppSettings(), connection: publicConnectionSettings() });
}

export async function PATCH(request: Request) {
  if (!isTrustedSameOriginRequest(request)) return NextResponse.json({ error: "拒绝非同源请求" }, { status: 403 });
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "设置内容无效" }, { status: 400 });
  const { apiKey, clearApiKey, apiBase, ...settings } = parsed.data;
  await writeAppSettings(settings);
  await updateMimoConfiguration({ apiKey, clearApiKey, apiBase });
  return NextResponse.json({ settings, connection: publicConnectionSettings() });
}
