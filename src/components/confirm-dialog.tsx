"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";

export function ConfirmDialog({ open, title, description, confirmText = "确认", danger = false, onConfirm, onCancel }: {
  open: boolean;
  title: string;
  description?: string;
  confirmText?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirmButton = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);
  useEffect(() => { onCancelRef.current = onCancel; }, [onCancel]);

  useEffect(() => {
    if (!open) return;
    confirmButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onCancelRef.current(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!open) return null;
  return (
    <div className="detail-backdrop" onMouseDown={onCancel}>
      <div className="confirm-dialog" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <AlertTriangle size={22} className={danger ? "danger-icon" : ""} />
        <strong>{title}</strong>
        {description && <p>{description}</p>}
        <div className="confirm-actions">
          <button type="button" className="button ghost" onClick={onCancel}>取消</button>
          <button type="button" className={danger ? "button danger" : "button primary"} ref={confirmButton} onClick={onConfirm}>{confirmText}</button>
        </div>
      </div>
    </div>
  );
}
