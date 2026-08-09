export function LoadingState({ rows = 4, compact = false, label = "正在加载内容" }: { rows?: number; compact?: boolean; label?: string }) {
  return (
    <div className={compact ? "loading-state compact" : "loading-state"} role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => <i key={index} />)}
    </div>
  );
}
