"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { IconButton } from "@/components/Shell";

interface ModalSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** Buttons beside Close */
  actions?: React.ReactNode;
  /** Stays in reach below the scrolling content */
  footer?: React.ReactNode;
  /** The content sets its own padding, e.g. for a photo that runs to the edges */
  flush?: boolean;
  children: React.ReactNode;
}

const DISMISS_PX = 90;

export function ModalSheet({
  open,
  onClose,
  title,
  subtitle,
  actions,
  footer,
  flush = false,
  children,
}: ModalSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);
  const pullFromRef = useRef<number | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };

    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, [onClose]);

  // Fallback light-dismiss for browsers without native closedby="any" (e.g. Safari)
  const isOutsideCard = (e: React.PointerEvent<HTMLDialogElement>) => {
    const panel = panelRef.current;
    if (!panel) return false;
    const r = panel.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDialogElement>) => {
    if ("closedBy" in HTMLDialogElement.prototype) return;
    pressedOutsideRef.current = isOutsideCard(e);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDialogElement>) => {
    if ("closedBy" in HTMLDialogElement.prototype) return;
    if (pressedOutsideRef.current && isOutsideCard(e)) {
      dialogRef.current?.close();
    }
    pressedOutsideRef.current = false;
  };

  function pull(e: React.PointerEvent) {
    const panel = panelRef.current;
    if (!panel) return;
    if (e.type === "pointerdown") {
      pullFromRef.current = e.clientY;
      e.currentTarget.setPointerCapture(e.pointerId);
      panel.style.transition = "none";
      return;
    }
    if (pullFromRef.current === null) return;
    const by = Math.max(0, e.clientY - pullFromRef.current);
    if (e.type === "pointermove") {
      panel.style.transform = `translateY(${by}px)`;
      return;
    }
    pullFromRef.current = null;
    panel.style.transition = "";
    panel.style.transform = "";
    if (e.type === "pointerup" && by > DISMISS_PX) dialogRef.current?.close();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="troupe-sheet"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div ref={panelRef} className="popup">
        <div
          className="pull"
          aria-hidden="true"
          onPointerDown={pull}
          onPointerMove={pull}
          onPointerUp={pull}
          onPointerCancel={pull}
        >
          <i />
        </div>
        <header className="winter flex min-h-[54px] flex-none items-center gap-1 pb-1.5 pl-(--pad) pr-[calc(var(--pad)-9px)] sm:min-h-[65px] sm:py-2">
          <div className="min-w-0 flex-1">
            <h2 id={titleId}>{title}</h2>
            {subtitle && (
              <p className="mt-0.5 text-xs text-muted">{subtitle}</p>
            )}
          </div>
          {actions}
          <IconButton
            icon={X}
            label="Close"
            onClick={() => dialogRef.current?.close()}
          />
        </header>
        <div
          className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${
            flush
              ? ""
              : "px-(--pad) pb-[calc(22px+var(--safe))] pt-3"
          }`}
        >
          {children}
        </div>
        {footer && (
          <footer className="winter flex flex-none gap-2 border-t border-line px-(--pad) pb-[calc(12px+var(--safe))] pt-3">
            {footer}
          </footer>
        )}
      </div>
    </dialog>
  );
}
