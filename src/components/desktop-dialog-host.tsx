"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, HelpCircle, Info, X, XCircle } from "lucide-react";

type DesktopDialogRequest = {
  id: number;
  type: "info" | "question" | "warning" | "error";
  title: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  dangerId: number;
  checkboxLabel: string;
};

type DesktopDialogBridge = {
  notifyDialogHostReady?: () => void;
  onDesktopDialog?: (cb: (req: DesktopDialogRequest) => void) => () => void;
  respondDesktopDialog?: (id: number, payload: { response: number; checkboxChecked: boolean }) => void;
};

export function DesktopDialogHost() {
  const [queue, setQueue] = useState<DesktopDialogRequest[]>([]);
  const [checked, setChecked] = useState(false);
  const request = queue[0] ?? null;

  const respond = useCallback((index: number, current: DesktopDialogRequest, checkboxChecked: boolean) => {
    const bridge = (window as Window & { shengyuDesktop?: DesktopDialogBridge }).shengyuDesktop;
    bridge?.respondDesktopDialog?.(current.id, { response: index, checkboxChecked });
    setQueue((prev) => prev.filter((item) => item.id !== current.id));
    setChecked(false);
  }, []);

  useEffect(() => {
    const win = window as Window & { shengyuDesktop?: DesktopDialogBridge; __shengyuDialogHostReady?: boolean };
    const bridge = win.shengyuDesktop;
    if (!bridge?.onDesktopDialog) return;
    const unsub = bridge.onDesktopDialog((next) => {
      setQueue((prev) => [...prev, next]);
    });
    win.__shengyuDialogHostReady = true;
    bridge.notifyDialogHostReady?.();
    return () => {
      win.__shengyuDialogHostReady = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!request) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        respond(request.cancelId, request, checked);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [request, checked, respond]);

  if (!request) return null;

  const Icon = request.type === "error"
    ? XCircle
    : request.type === "warning"
      ? AlertTriangle
      : request.type === "question"
        ? HelpCircle
        : Info;

  return (
    <div
      className="modal-backdrop shengyu-dialog-backdrop"
      onMouseDown={() => respond(request.cancelId, request, checked)}
    >
      <div
        className="shengyu-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={request.title || request.message}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="shengyu-dialog-head">
          <span className={`shengyu-dialog-badge tone-${request.type}`} aria-hidden="true">
            <Icon size={18} />
          </span>
          <div className="shengyu-dialog-titles">
            {request.title && <span className="shengyu-dialog-eyebrow">{request.title}</span>}
            <strong>{request.message}</strong>
          </div>
          <button
            type="button"
            className="shengyu-dialog-close"
            aria-label="关闭弹窗"
            onClick={() => respond(request.cancelId, request, checked)}
          >
            <X size={15} />
          </button>
        </div>

        {request.detail && <p className="shengyu-dialog-detail">{request.detail}</p>}

        {request.checkboxLabel && (
          <label className="shengyu-dialog-checkbox">
            <input
              type="checkbox"
              checked={checked}
              onChange={(event) => setChecked(event.target.checked)}
            />
            <span>{request.checkboxLabel}</span>
          </label>
        )}

        <div className={request.buttons.length >= 4 ? "shengyu-dialog-actions grid-2x2" : "shengyu-dialog-actions"}>
          {request.buttons.map((label, idx) => {
            const cls = idx === request.defaultId
              ? "button primary compact-btn"
              : idx === request.dangerId
                ? "button danger compact-btn"
                : "button ghost compact-btn";
            return (
              <button
                key={`${idx}-${label}`}
                type="button"
                className={cls}
                onClick={() => respond(idx, request, checked)}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
