"use client";

import { useMemo } from "react";

export function WaveRibbon({ active = false, compact = false }: { active?: boolean; compact?: boolean }) {
  const bars = useMemo(() => Array.from({ length: compact ? 40 : 78 }, (_, index) => {
    const wave = Math.sin(index * 0.73) * 18 + Math.cos(index * 0.31) * 11;
    return Math.max(8, Math.min(54, 25 + wave));
  }), [compact]);
  return (
    <div className={`wave-ribbon ${active ? "is-active" : ""} ${compact ? "compact" : ""}`} aria-label={active ? "正在生成声纹" : "音频声纹预览"}>
      {bars.map((height, index) => <i key={index} style={{ height, animationDelay: `${index * 18}ms` }} />)}
    </div>
  );
}

