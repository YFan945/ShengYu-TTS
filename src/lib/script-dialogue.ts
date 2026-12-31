import type { ScriptSegment, VoiceAssetDto } from "@/lib/types";

export function parseDialogue(script: string) {
  const parts: Array<{ role?: string; text: string }> = [];
  for (const rawLine of script.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^([^:：\n]{1,24})[:：]\s*(.+)$/.exec(line);
    // Keep URLs as text.
    if (match && !match[2].startsWith("//")) {
      parts.push({ role: match[1].trim(), text: match[2].trim() });
    } else {
      parts.push({ text: line });
    }
  }
  return parts;
}

export function combineDirections(baseDirection: string, lineDirection?: string): string {
  const base = (baseDirection || "").trim().replace(/[，,。；;]+$/, "");
  const local = (lineDirection || "").trim();
  if (!local) return (baseDirection || "").trim();
  if (!base) return local;
  if (base === local || base.includes(local)) return (baseDirection || "").trim();
  return `${base}，${local}`;
}

export function extractLocalDirection(fullDirection: string, baseDirection: string): string {
  const full = (fullDirection || "").trim();
  const base = (baseDirection || "").trim().replace(/[，,。；;]+$/, "");
  if (!full) return "";
  if (!base) return full;
  if (full === base) return "";
  for (const sep of ["，", ",", "；", ";", " "]) {
    if (full.startsWith(base + sep)) {
      return full.slice(base.length + sep.length).trim();
    }
  }
  return full !== (baseDirection || "").trim() ? full : "";
}

export function inferRoleBaseDirection(directions: string[]): string {
  if (!directions.length) return "";
  // 若该角色存在无导演词的片段，说明该角色没有统一的全局默认导演词
  if (directions.some((d) => !d.trim())) return "";
  const nonEmpty = directions.map((d) => d.trim());
  if (nonEmpty.length === 1) return nonEmpty[0];
  // 优先选出最短且被所有片段作为前缀共享的全局导演词
  const sorted = [...new Set(nonEmpty)].sort((a, b) => a.length - b.length);
  const shortest = sorted[0];
  const shortestClean = shortest.replace(/[，,。；;]+$/, "");
  const allShareShortest = nonEmpty.every(
    (d) => d === shortest || d.startsWith(shortestClean + "，") || d.startsWith(shortestClean + ","),
  );
  if (allShareShortest) return shortest;
  // 若所有片段都各自带有括号补充，提取按逗号对齐的最长公共前缀
  const splitList = nonEmpty.map((d) => d.split("，"));
  const minLen = Math.min(...splitList.map((parts) => parts.length));
  const common: string[] = [];
  for (let i = 0; i < minLen; i += 1) {
    const token = splitList[0][i];
    if (splitList.every((parts) => parts[i] === token)) {
      common.push(token);
    } else {
      break;
    }
  }
  if (common.length > 0) return common.join("，");
  return nonEmpty[0];
}

export function applyRoleTemplate(
  segments: ScriptSegment[],
  role: string,
  voiceAssetId: string,
  direction: string,
  previousBaseDirection?: string,
) {
  const normalizeRole = (value: string | undefined | null) =>
    value === undefined || value === null ? "" : value.trim() || "旁白";
  const targetRole = normalizeRole(role);
  const prevBase = previousBaseDirection !== undefined
    ? previousBaseDirection
    : inferRoleBaseDirection(segments.filter((s) => normalizeRole(s.role) === targetRole).map((s) => s.direction));
  const cleanPrevBase = prevBase.trim().replace(/[，,。；;]+$/, "");
  const directionUnchanged = direction.trim() === prevBase.trim();
  return segments.map((segment) => {
    if (normalizeRole(segment.role) !== targetRole) return segment;
    let nextDirection: string;
    if (directionUnchanged) {
      nextDirection = segment.direction;
    } else {
      const localSuffix = extractLocalDirection(segment.direction, prevBase);
      nextDirection = localSuffix && (!cleanPrevBase || segment.direction.trim().startsWith(cleanPrevBase))
        ? combineDirections(direction, localSuffix)
        : direction;
    }
    if (segment.voiceAssetId !== voiceAssetId || segment.direction !== nextDirection) {
      return { ...segment, voiceAssetId, direction: nextDirection, generationId: null, audioUrl: null };
    }
    return segment;
  });
}

export interface ParsedRoleConfig {
  role: string;
  voiceAssetId: string;
  rawVoice: string;
  autoMatched: boolean;
  direction: string;
}

export interface ParsedScriptSegment {
  role: string;
  voiceAssetId: string;
  direction: string;
  text: string;
}

export interface StructuredScriptResult {
  roles: ParsedRoleConfig[];
  segments: ParsedScriptSegment[];
  pauseMs?: number;
}

export type VoiceMatchCandidate = Pick<VoiceAssetDto, "id" | "name">;

export function matchVoiceByName(rawName: string, voices: VoiceMatchCandidate[]): VoiceMatchCandidate | null {
  const needle = rawName.trim().toLowerCase();
  if (!needle) return null;
  return (
    voices.find((voice) => voice.name.trim().toLowerCase() === needle) ||
    voices.find((voice) => voice.name.trim().toLowerCase().includes(needle) || needle.includes(voice.name.trim().toLowerCase())) ||
    null
  );
}

function parsePauseValue(raw: string): number | undefined {
  const cleaned = raw.trim().toLowerCase();
  const secMatch = /^(\d+(?:\.\d+)?)\s*s$/.exec(cleaned);
  if (secMatch) return Math.max(0, Math.min(5000, Math.round(Number(secMatch[1]) * 1000)));
  const msMatch = /^(\d+)\s*(?:ms)?$/.exec(cleaned);
  if (msMatch) return Math.max(0, Math.min(5000, Number(msMatch[1])));
  return undefined;
}

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseYamlFrontmatter(
  block: string,
  ensureRole: (role: string, voiceHint: string, directionHint: string) => ParsedRoleConfig,
): { pauseMs?: number } {
  let pauseMs: number | undefined;
  let inVoices = false;
  let currentRole: string | null = null;
  let voicesIndent = 0;

  for (const rawLine of block.split(/\r?\n/)) {
    if (!rawLine.trim() || rawLine.trim().startsWith("#")) continue;
    const indent = rawLine.length - rawLine.trimStart().length;
    const trimmed = rawLine.trim();

    if (indent === 0) {
      inVoices = false;
      currentRole = null;
      const topMatch = /^([^:：\n]+)[:：]\s*(.*)$/.exec(trimmed);
      if (!topMatch) continue;
      const key = topMatch[1].trim().toLowerCase();
      const val = stripQuotes(topMatch[2]);
      if (key === "pause" || key === "停顿" || key === "default_pause") {
        pauseMs = parsePauseValue(val);
      } else if (key === "voices" || key === "roles" || key === "cast" || key === "角色" || key === "角色声音") {
        inVoices = true;
      }
      continue;
    }

    if (!inVoices) continue;

    if (currentRole && indent > voicesIndent) {
      const propMatch = /^([^:：\n]+)[:：]\s*(.+)$/.exec(trimmed);
      if (propMatch) {
        const propKey = propMatch[1].trim().toLowerCase();
        const propVal = stripQuotes(propMatch[2]);
        if (propKey === "voice" || propKey === "音色" || propKey === "声音") {
          ensureRole(currentRole, propVal, "");
        } else if (propKey === "direction" || propKey === "style" || propKey === "导演" || propKey === "导演指令" || propKey === "提示词") {
          ensureRole(currentRole, "", propVal);
        }
      }
      continue;
    }

    const roleMatch = /^([^:：\n]{1,24})[:：]\s*(.*)$/.exec(trimmed);
    if (roleMatch) {
      voicesIndent = indent;
      currentRole = stripQuotes(roleMatch[1]);
      const rest = stripQuotes(roleMatch[2]);
      if (rest) {
        const [voicePart, dirPart] = rest.split(/[|｜]/).map((item) => item.trim());
        ensureRole(currentRole, voicePart || "", dirPart || "");
        currentRole = null;
      } else {
        ensureRole(currentRole, "", "");
      }
    }
  }

  return { pauseMs };
}

/**
 * 解析支持 YAML Frontmatter + 中文剧本正文（并向下兼容简写角色头部）的长文本多角色脚本。
 */
export function parseStructuredScript(
  rawScript: string,
  voices: VoiceMatchCandidate[],
  defaultVoiceId: string,
  defaultDirection = "",
  overrides?: {
    voiceByRole?: Record<string, string>;
    directionByRole?: Record<string, string>;
  },
): StructuredScriptResult {
  const roleConfigs = new Map<string, ParsedRoleConfig>();
  const voiceOverrides = overrides?.voiceByRole || {};
  const directionOverrides = overrides?.directionByRole || {};

  const ensureRole = (roleName: string, voiceHint: string, directionHint: string): ParsedRoleConfig => {
    const cleanRole = roleName.trim() || "旁白";
    const existing = roleConfigs.get(cleanRole);
    const hasVoiceOverride = Boolean(voiceOverrides[cleanRole]);
    const hasDirOverride = directionOverrides[cleanRole] !== undefined;

    if (!existing) {
      const matched = voiceHint ? matchVoiceByName(voiceHint, voices) : null;
      const created: ParsedRoleConfig = {
        role: cleanRole,
        voiceAssetId: voiceOverrides[cleanRole] || matched?.id || defaultVoiceId || voices[0]?.id || "",
        rawVoice: voiceHint,
        autoMatched: Boolean(matched),
        direction: hasDirOverride ? directionOverrides[cleanRole] : directionHint,
      };
      roleConfigs.set(cleanRole, created);
      return created;
    }

    if (voiceHint && !hasVoiceOverride) {
      const matched = matchVoiceByName(voiceHint, voices);
      existing.rawVoice = voiceHint;
      existing.autoMatched = Boolean(matched);
      if (matched) existing.voiceAssetId = matched.id;
    }
    if (directionHint && !hasDirOverride) {
      existing.direction = directionHint;
    }
    return existing;
  };

  let body = String(rawScript || "");
  let pauseMs: number | undefined;

  // 1) 标准 YAML Frontmatter: 开头 --- ... ---
  const frontmatterMatch = /^\s*---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(body);
  if (frontmatterMatch) {
    const parsedMeta = parseYamlFrontmatter(frontmatterMatch[1], ensureRole);
    pauseMs = parsedMeta.pauseMs;
    body = body.slice(frontmatterMatch[0].length);
  }

  // 2) 解析正文（同时兼容无 Frontmatter 时的简写角色设定头）
  const rawSegments: Array<{ role: string; text: string; voiceOverride?: string; directionOverride?: string }> = [];
  let inDialogue = Boolean(frontmatterMatch);
  let prevWasBlank = false;

  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      prevWasBlank = true;
      continue;
    }

    // 跳过分节标题与分隔线（如 [角色声音]、---）
    if (/^(?:[\[【]?(?:角色声音|角色设定|角色配置|声音设定|人物设定|配音表|cast)[\]】]?[:：]?|-{3,}|={3,})$/i.test(line)) {
      continue;
    }

    // 简写角色配置行：旁白 = 冰糖 | 温暖松弛 或 @旁白：冰糖
    const assignMatch = /^(?:@)?([^=:：→\-\n]{1,20})\s*(?:=|＝|->|→)\s*([^|｜\n]+?)(?:\s*[|｜]\s*(.+))?$/.exec(line);
    const atColonMatch = /^@([^:：\n]{1,20})[:：]\s*([^|｜\n]+?)(?:\s*[|｜]\s*(.+))?$/.exec(line);
    if (assignMatch || atColonMatch) {
      const match = assignMatch || atColonMatch;
      if (match) ensureRole(match[1], match[2].trim(), (match[3] || "").trim());
      prevWasBlank = false;
      continue;
    }

    // 冒号行：可能是开头“旁白：冰糖”，或正文“角色：台词” / “角色（语气或音色）：台词”
    const colonMatch = /^([^:：\n]{1,36})[:：]\s*(.+)$/.exec(line);
    if (colonMatch && !colonMatch[2].startsWith("//")) {
      const leftRaw = colonMatch[1].trim();
      const rightRaw = colonMatch[2].trim();

      if (!inDialogue) {
        const [maybeVoice, maybeDir] = rightRaw.split(/[|｜]/).map((s) => s.trim());
        const exactVoice = matchVoiceByName(maybeVoice || "", voices);
        if (exactVoice && maybeVoice.length <= 20) {
          ensureRole(leftRaw, maybeVoice, maybeDir || "");
          prevWasBlank = false;
          continue;
        }
      }

      inDialogue = true;
      let roleName = leftRaw;
      let lineVoiceOverride: string | undefined;
      let lineDirOverride: string | undefined;

      // Fountain 风格括号提示：角色（压低声音） 或 角色（冰糖） 或 角色（冰糖 | 压低声音）
      const parenMatch = /^(.+?)[（(]([^）)]+)[）)]$/.exec(leftRaw);
      if (parenMatch) {
        roleName = parenMatch[1].trim();
        const inside = parenMatch[2].trim();
        const [firstPart, secondPart] = inside.split(/[|｜]/).map((s) => s.trim());
        const matchedInlineVoice = matchVoiceByName(firstPart || "", voices);
        if (matchedInlineVoice) {
          ensureRole(roleName, firstPart || "", "");
          lineVoiceOverride = matchedInlineVoice.id;
          if (secondPart) lineDirOverride = secondPart;
        } else {
          lineDirOverride = inside;
        }
      }

      const cfg = ensureRole(roleName, "", "");
      rawSegments.push({
        role: cfg.role,
        text: rightRaw,
        voiceOverride: lineVoiceOverride,
        directionOverride: lineDirOverride,
      });
      prevWasBlank = false;
      continue;
    }

    // 普通无冒号文本行
    inDialogue = true;
    if (rawSegments.length > 0 && !prevWasBlank) {
      rawSegments[rawSegments.length - 1].text += "\n" + line;
    } else {
      const cfg = ensureRole("旁白", "", "");
      rawSegments.push({ role: cfg.role, text: line });
    }
    prevWasBlank = false;
  }

  const roles = Array.from(roleConfigs.values());
  const segments: ParsedScriptSegment[] = rawSegments.map((item) => {
    const cfg = roleConfigs.get(item.role);
    const baseDirection = (cfg?.direction || defaultDirection).trim();
    return {
      role: item.role,
      voiceAssetId: item.voiceOverride || cfg?.voiceAssetId || defaultVoiceId || voices[0]?.id || "",
      direction: combineDirections(baseDirection, item.directionOverride),
      text: item.text,
    };
  });

  return { roles, segments, pauseMs };
}

/**
 * 将当前多段脚本导出为标准的 YAML Frontmatter + 中文剧本 Markdown 文本。
 */
export function formatStructuredScript(
  segments: ScriptSegment[],
  voices: VoiceMatchCandidate[],
  defaultPauseMs = 300,
): string {
  const voiceNameOf = (id: string) => voices.find((v) => v.id === id)?.name || id;
  const roleTemplates = new Map<string, { voiceName: string; direction: string }>();

  for (const seg of segments) {
    const role = (seg.role || "旁白").trim() || "旁白";
    if (!roleTemplates.has(role)) {
      const roleDirs = segments
        .filter((item) => ((item.role || "旁白").trim() || "旁白") === role)
        .map((item) => item.direction);
      roleTemplates.set(role, {
        voiceName: voiceNameOf(seg.voiceAssetId),
        direction: inferRoleBaseDirection(roleDirs),
      });
    }
  }

  const headerLines = ["---", `pause: ${defaultPauseMs}ms`, "voices:"];
  for (const [role, tpl] of roleTemplates) {
    if (tpl.direction) {
      headerLines.push(`  ${role}:`);
      headerLines.push(`    voice: ${tpl.voiceName}`);
      headerLines.push(`    direction: ${tpl.direction}`);
    } else {
      headerLines.push(`  ${role}: ${tpl.voiceName}`);
    }
  }
  headerLines.push("---", "");

  const bodyLines = segments.map((seg) => {
    const role = (seg.role || "旁白").trim() || "旁白";
    const tpl = roleTemplates.get(role);
    const dir = seg.direction.trim();
    const localDir = tpl ? extractLocalDirection(dir, tpl.direction) : "";
    const prefix = localDir ? `${role}（${localDir}）` : role;
    return `${prefix}：${seg.text.trim()}`;
  });

  return [...headerLines, ...bodyLines].join("\n");
}

export const SAMPLE_STRUCTURED_SCRIPT = `---
pause: 300ms
voices:
  旁白:
    voice: 冰糖
    direction: 温暖、松弛，语速稍慢
  旅人:
    voice: 白桦
    direction: 沉稳低沉，略带风尘感
  小女孩: 茉莉
---

旁白：傍晚的海风从窗外吹进来，带着一点潮湿的咸味。[停顿片刻]
旅人：你听，码头的渡轮刚刚靠岸，最后一班船比平时晚了五分钟。
小女孩（压低声音、带点神秘感）：[轻笑] 那我们快跑过去吧，再晚海边的雾就要起啦！
旁白：街角的灯一盏盏亮起，这座小岛的夜晚才真正开始。`;

export const AI_SCRIPT_PROMPT_TEMPLATE = `请帮我写一段多角色中文语音剧本，严格按以下“YAML Frontmatter + 剧本正文”格式输出，方便我直接导入声屿配音：

---
pause: 300ms
voices:
  角色A:
    voice: 音色名（如：冰糖 / 白桦 / 茉莉 / 苏打 / 夜航电台）
    direction: 该角色的整体导演指令（情绪、语速、气质）
  角色B:
    voice: 音色名
    direction: 整体导演指令
---

角色A：台词内容，可在句中自然加入 [停顿片刻] [轻笑] [叹气] [气声] 等细粒度标签。
角色B（针对这一句的临时语气覆盖）：台词内容。`;

/**
 * 将长文本按段落和句末标点智能拆分为适合 TTS 分段合成的片段数组。
 */
export function splitLongTextIntoChunks(raw: string, maxChars = 320): string[] {
  const normalized = raw.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return [];
  const limit = Math.max(80, maxChars);
  const paragraphs = normalized.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= limit) {
      chunks.push(para);
      continue;
    }
    // 按中英文句末标点切分，保留标点在句尾
    const sentences = para.match(/[^。！？；.!?;…\n]+[。！？；.!?;…]*["”’」』）)]*/g) ?? [para];
    let current = "";
    for (const rawSentence of sentences) {
      const sentence = rawSentence.trim();
      if (!sentence) continue;
      if (sentence.length > limit) {
        if (current) {
          chunks.push(current);
          current = "";
        }
        // 单句超长时再按逗号/顿号或硬切
        const subParts = sentence.match(/[^，、,;]+(?:[，、,;]+|$)/g) ?? [sentence];
        let subBuf = "";
        for (const sub of subParts) {
          if (sub.length > limit) {
            if (subBuf) { chunks.push(subBuf.trim()); subBuf = ""; }
            for (let i = 0; i < sub.length; i += limit) {
              chunks.push(sub.slice(i, i + limit).trim());
            }
          } else if ((subBuf + sub).length > limit) {
            if (subBuf) chunks.push(subBuf.trim());
            subBuf = sub;
          } else {
            subBuf += sub;
          }
        }
        if (subBuf.trim()) chunks.push(subBuf.trim());
        continue;
      }
      if (!current) {
        current = sentence;
      } else if (current.length + sentence.length <= limit) {
        current += sentence;
      } else {
        chunks.push(current);
        current = sentence;
      }
    }
    if (current) chunks.push(current);
  }
  return chunks.filter(Boolean);
}
