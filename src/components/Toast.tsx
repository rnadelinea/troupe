"use client";

import { useEffect, useState } from "react";

export interface ToastMessage {
  message: string;
  canUndo: boolean;
}

const LEAVE_MS = 160;

/** Never in the way: taps go through it, and the next tap anywhere puts it away.
    One message at a time. A new one swaps its words in place, and the last one slips away. */
export function Toast({
  toast,
  onUndo,
  onDismiss,
}: {
  toast: ToastMessage | null;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const [last, setLast] = useState(toast);
  if (toast && toast !== last) setLast(toast);

  useEffect(() => {
    if (toast || !last) return;
    const timer = setTimeout(() => setLast(null), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [toast, last]);

  const open = Boolean(toast);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.(".toast button")) onDismiss();
    };
    window.addEventListener("pointerdown", dismiss, true);
    return () => window.removeEventListener("pointerdown", dismiss, true);
  }, [open, onDismiss]);

  const shown = toast ?? last;
  return (
    <div className="toast-anchor winter" role="status" aria-live="polite">
      {shown && (
        <div className="toast" data-leaving={toast ? undefined : ""} inert={!toast}>
          <span key={shown.message} className="swap">
            {shown.message}
          </span>
          {shown.canUndo && (
            <button type="button" onClick={onUndo}>
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
