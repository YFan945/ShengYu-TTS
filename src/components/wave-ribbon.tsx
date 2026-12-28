"use client";

import { useMemo } from "react";

export function WaveRibbon({ active = false, compact = false }: { active?: boolean; compact?: boolean }) {
  // compact 用于历史列表每行一个实例，条数从 40 降到 14，避免百行列表渲染数千动画节点。
  const bars = useMemo(() => Array.from({ length: compact ? 14 : 116 }, (_, index) => {
    const wave = Math.sin(index * 0.73) * 18 + Math.cos(index * 0.31) * 11;
    return Math.max(8, Math.min(54, 25 + wave));
  }), [compact]);
  return (
    <div className={`wave-ribbon ${active ? "is-active" : ""} ${compact ? "compact" : ""}`} aria-hidden="true">
      {bars.map((height, index) => <i key={index} style={{ height, animationDelay: `${index * 18}ms` }} />)}
    </div>
  );
}

