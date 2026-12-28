function srtTime(milliseconds: number) {
  const time = [
    Math.floor(milliseconds / 3_600_000),
    Math.floor(milliseconds / 60_000) % 60,
    Math.floor(milliseconds / 1000) % 60,
  ].map((value) => String(value).padStart(2, "0")).join(":");
  return time + "," + String(milliseconds % 1000).padStart(3, "0");
}

export function buildSrt(cues: Array<{ startMs: number; endMs: number; text: string }>) {
  return cues.map(({ startMs, endMs, text }, index) => {
    const spoken = text.trim().replace(/^\(唱歌\)/, "").replace(/\[[^\]\r\n]+\]/g, "").replace(/\s+/g, " ").trim();
    return [index + 1, srtTime(startMs) + " --> " + srtTime(Math.max(startMs + 1, endMs)), spoken].join("\r\n");
  }).join("\r\n\r\n") + "\r\n";
}
