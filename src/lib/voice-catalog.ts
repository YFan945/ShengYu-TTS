export const CN_PREVIEW = "你好，这里是声屿。愿这段声音，为你的故事带来恰到好处的温度。";
export const EN_PREVIEW = "Hello, this is Shengyu. Let this voice bring the right tone to your story.";

export type SystemVoiceSeed = {
  id: string; kind: "preset" | "design"; name: string; description: string;
  providerVoiceId?: string; language: "zh" | "en"; gender: "female" | "male" | "neutral";
  tags: string[]; recipe?: Record<string, string>;
};

const presets: SystemVoiceSeed[] = [
  ["mimo_default", "智能默认", "自然通用，适合快速试听", "zh", "neutral", ["通用", "自然"]],
  ["冰糖", "冰糖", "清甜通透的中文女声", "zh", "female", ["清甜", "广告"]],
  ["茉莉", "茉莉", "温柔亲切的中文女声", "zh", "female", ["温柔", "叙事"]],
  ["苏打", "苏打", "明朗有活力的中文男声", "zh", "male", ["活力", "短视频"]],
  ["白桦", "白桦", "沉稳可靠的中文男声", "zh", "male", ["沉稳", "纪实"]],
  ["Mia", "Mia", "Bright and friendly English female voice", "en", "female", ["bright", "story"]],
  ["Chloe", "Chloe", "Warm and composed English female voice", "en", "female", ["warm", "narration"]],
  ["Milo", "Milo", "Youthful and lively English male voice", "en", "male", ["youthful", "social"]],
  ["Dean", "Dean", "Confident and grounded English male voice", "en", "male", ["confident", "documentary"]],
].map(([providerVoiceId, name, description, language, gender, tags]) => ({
  id: `system-preset-${providerVoiceId}`, kind: "preset" as const, providerVoiceId,
  name, description, language, gender, tags,
} as SystemVoiceSeed));

const designs: SystemVoiceSeed[] = [
  ["朝露少女", "十八岁左右的女声，清澈轻盈，微带笑意，语速明快", "female", ["清澈", "青春"]],
  ["夜航电台", "三十岁左右的中性声音，低缓、松弛，像深夜电台主播", "neutral", ["低缓", "电台"]],
  ["清朗学长", "二十多岁的男声，干净清朗，表达耐心且有亲和力", "male", ["清朗", "教程"]],
  ["沉稳纪实", "四十岁左右的男声，声线厚实，克制、可信，节奏稳定", "male", ["沉稳", "纪录片"]],
  ["元气伙伴", "年轻中性声音，充满活力和感染力，节奏轻快", "neutral", ["元气", "活动"]],
  ["温柔母亲", "四十岁左右的女声，柔和包容，有安定人心的力量", "female", ["柔和", "陪伴"]],
  ["古风书生", "青年男声，清雅温润，吐字稳重，带古典叙事感", "male", ["古风", "有声书"]],
  ["冷静研究员", "成年中性声音，理性克制，发音精准，信息密度高", "neutral", ["理性", "科普"]],
  ["童话精灵", "轻盈空灵的年轻女声，好奇、灵动，富有想象力", "female", ["童话", "灵动"]],
  ["硬朗探员", "三十多岁的男声，略带沙哑，简洁果断，节奏紧凑", "male", ["硬朗", "剧情"]],
  ["都市知性", "三十岁左右的女声，知性从容，咬字清晰，现代感强", "female", ["知性", "品牌"]],
  ["轻喜剧搭档", "年轻中性声音，语气俏皮，停顿灵活，擅长轻松叙事", "neutral", ["俏皮", "轻喜剧"]],
].map(([name, description, gender, tags], index) => ({
  id: `system-design-${index + 1}`, kind: "design" as const, name, description,
  language: "zh" as const, gender, tags, recipe: { description },
} as SystemVoiceSeed));

export const SYSTEM_VOICES = [...presets, ...designs];

export function previewTextFor(language: string) { return language === "en" ? EN_PREVIEW : CN_PREVIEW; }
