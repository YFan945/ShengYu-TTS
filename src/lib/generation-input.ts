import { generationRequestSchema } from "@/lib/types";
import type { GenerationRequest } from "@/lib/types";

// 历史行可能因异常写入留下损坏的 input_json，降级为占位请求避免整页崩溃。
export const FALLBACK_INPUT: GenerationRequest = { mode: "preset", voice: "mimo_default", text: "（原始请求数据已损坏）", direction: "", format: "wav" };

export function parseGenerationInput(value: string | null): GenerationRequest {
  if (!value) return FALLBACK_INPUT;
  try {
    const parsed = generationRequestSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : FALLBACK_INPUT;
  } catch {
    return FALLBACK_INPUT;
  }
}
