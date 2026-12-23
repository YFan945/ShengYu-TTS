"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="route-fallback" role="alert">
      <AlertTriangle size={28} />
      <strong>页面出了点问题</strong>
      <span>{error.message || "发生未知错误，请重试。"}</span>
      <button className="button primary" onClick={reset}><RotateCcw size={15} />重试</button>
    </div>
  );
}
