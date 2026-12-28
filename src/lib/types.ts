import { z } from "zod";

export const outputFormatSchema = z.enum(["wav", "mp3", "pcm16"]);
export type OutputFormat = z.infer<typeof outputFormatSchema>;

const shared = {
  projectId: z.string().min(1).optional(),
  text: z.string().trim().max(16000),
  format: outputFormatSchema.default("wav"),
};

export const generationRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("preset"),
    ...shared,
    text: shared.text.min(1, "请输入要合成的文本"),
    voice: z.enum(["mimo_default", "冰糖", "茉莉", "苏打", "白桦", "Mia", "Chloe", "Milo", "Dean"]),
    direction: z.string().trim().max(4000).default(""),
  }),
  z.object({
    mode: z.literal("design"),
    ...shared,
    description: z.string().trim().min(1, "请输入音色描述").max(4000),
    optimizeTextPreview: z.boolean().default(false),
  }).refine((value) => value.optimizeTextPreview || value.text.length > 0, {
    message: "未开启智能试听文本时，必须填写合成文本",
    path: ["text"],
  }),
  z.object({
    mode: z.literal("clone"),
    ...shared,
    text: shared.text.min(1, "请输入要合成的文本"),
    voiceAssetId: z.string().min(1, "请选择克隆音色"),
    direction: z.string().trim().max(4000).default(""),
  }),
]);

export type GenerationRequest = z.infer<typeof generationRequestSchema>;
export type StudioMode = GenerationRequest["mode"];

export const synthesisRequestSchema = z.object({
  projectId: z.string().min(1).optional(),
  voiceAssetId: z.string().min(1, "请选择音色"),
  text: z.string().trim().min(1, "请输入要合成的文本").max(16000),
  direction: z.string().trim().max(4000).default(""),
  format: outputFormatSchema.default("wav"),
});
export type SynthesisRequest = z.infer<typeof synthesisRequestSchema>;

export const bulkActionSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, "请选择要处理的记录").max(100, "一次最多处理 100 条记录"),
  action: z.enum(["trash", "restore", "purge"]),
});

export const cleanupActionSchema = z.object({ action: z.enum(["expired", "trash", "previews", "failed"]) });

export type VoiceAssetDto = {
  id: string; kind: "preset" | "design" | "clone"; origin: "official" | "builtin" | "user";
  name: string; description: string; providerVoiceId: string | null; language: string; gender: string;
  tags: string[]; authorized: boolean; favorite: boolean; protected: boolean; hasSample: boolean;
  previewAudioUrl: string | null; sampleAudioUrl: string | null; previewText: string; createdAt: number; updatedAt: number;
  capabilities: { streaming: boolean; direction: boolean; tags: boolean; singing: boolean };
};

export type StreamEvent =
  | { type: "metadata"; generationId: string; sampleRate: number }
  | { type: "audio"; data: string }
  | { type: "done"; generation: GenerationDto }
  | { type: "error"; message: string; code?: number };

export type ScriptSegment = {
  id: string;
  role?: string;
  voiceAssetId: string;
  direction: string;
  text: string;
  pauseMs: number;
  generationId?: string | null;
  audioUrl?: string | null;
};

export type ProjectDto = {
  id: string;
  title: string;
  script: string;
  defaultMode: string;
  voiceAssetId?: string | null;
  direction?: string;
  segmentsJson?: string | null;
  createdAt: number;
  updatedAt: number;
};

export type GenerationDto = {
  id: string;
  projectId: string | null;
  voiceAssetId: string | null;
  mode: StudioMode;
  model: string;
  status: "queued" | "running" | "completed" | "failed";
  input: GenerationRequest;
  audioUrl: string | null;
  format: OutputFormat;
  usage: Record<string, unknown> | null;
  error: string | null;
  elapsedMs: number | null;
  durationMs: number | null;
  voiceSnapshot: { id: string; name: string; kind: string; origin: string; description?: string } | null;
  deletedAt: number | null;
  purgeAt: number | null;
  createdAt: number;
};
