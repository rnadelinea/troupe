"use client";

import { growInto } from "@/lib/flight";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { IconButton } from "@/components/Shell";

interface ModalSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** Buttons at the top right */
  actions?: React.ReactNode;
  /** A warning kept in view above the footer */
  notice?: React.ReactNode;
  /** The button that finishes the job, top right. Close then reads Cancel */
  done?: React.ReactNode;
  /** Stays in reach below the scrolling content */
  footer?: React.ReactNode;
  /** The sheet's main choice, under the title */
  cover?: React.ReactNode;
  /** The content opens with a photo that takes the cover's place, and shows the title itself */
  photoCover?: boolean;
  children: React.ReactNode;
}

/** Let go this far down, or flicked this fast (px per ms), and the sheet leaves */
const DISMISS_PX = 90;
const FLICK = 0.45;
/** Drags that start on these are theirs, not the sheet's */
const OWN_DRAG = 'input, textarea, select, [role="slider"], .filter-bar, .maplibregl-map';

export function ModalSheet({
  open,
  onClose,
  title,
  subtitle,
  actions,
  notice,
  done,
  footer,
  cover,
  photoCover = false,
  children,
}: ModalSheetProps) {
  // Keep the content through the native exit transition, then release its DOM and effects.
  const [exiting, setExiting] = useState(false);
  useEffect(() => {
    if (open) {
      setExiting(true);
      return;
    }
    if (!exiting) return;
    const timer = window.setTimeout(() => setExiting(false), 310);
    return () => window.clearTimeout(timer);
  }, [open, exiting]);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pullRef = useRef<{ from: number; by: number; at: number; speed: number } | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      delete dialog.dataset.tried;
      dialog.showModal();
      const picture = photoCover && dialog.querySelector<HTMLElement>(".photo-track");
      if (picture) growInto(dialog, picture);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      // The event comes late. By then the sheet may be open again, and should stay open
      if (dialog.open) return;
      dialog.returnValue = "";
      onClose();
    };

    // Fields turn red once saving was tried, not before anything is filled in
    const handleInvalid = () => {
      dialog.dataset.tried = "";
    };

    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("invalid", handleInvalid, true);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("invalid", handleInvalid, true);
    };
  }, [onClose]);

  // Fallback light-dismiss for browsers without native closedby="any" (e.g. Safari)
  const isOutsideCard = (e: React.PointerEvent<HTMLDialogElement>) => {
    const panel = panelRef.current;
    if (!panel || e.target !== e.currentTarget) return false;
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

  const grab = useCallback((y: number) => {
    const panel = panelRef.current;
    // Only a bottom sheet pulls down. On a wide screen it's a centred dialog
    if (!panel || matchMedia("(min-width: 640px)").matches) return false;
    pullRef.current = { from: y, by: 0, at: performance.now(), speed: 0 };
    panel.style.transition = "none";
    return true;
  }, []);

  const drag = useCallback((y: number) => {
    const panel = panelRef.current;
    const pull = pullRef.current;
    if (!panel || !pull) return;
    const by = Math.max(0, y - pull.from);
    const now = performance.now();
    const speed = (by - pull.by) / Math.max(1, now - pull.at);
    pullRef.current = { from: pull.from, by, at: now, speed: pull.speed * 0.4 + speed * 0.6 };
    panel.style.transform = `translateY(${by}px)`;
    // The page behind comes back into view as the sheet leaves
    dialogRef.current?.style.setProperty("--pulled", String(Math.min(1, by / panel.offsetHeight)));
  }, []);

  const letGo = useCallback((cancelled = false) => {
    const panel = panelRef.current;
    const pull = pullRef.current;
    pullRef.current = null;
    if (!panel || !pull) return;
    panel.style.transition = "";
    panel.style.transform = "";
    dialogRef.current?.style.removeProperty("--pulled");
    // A finger that stopped before letting go isn't flicking
    const speed = performance.now() - pull.at > 80 ? 0 : pull.speed;
    const leaves = speed > FLICK ? pull.by > 12 : pull.by > DISMISS_PX && speed > -FLICK;
    if (!cancelled && leaves) dialogRef.current?.close();
  }, []);

  function pull(e: React.PointerEvent) {
    if (e.type === "pointerdown") {
      if (grab(e.clientY)) e.currentTarget.setPointerCapture(e.pointerId);
    } else if (e.type === "pointermove") drag(e.clientY);
    else letGo(e.type === "pointercancel");
  }

  // A sheet that only shows something can be pulled down from anywhere, once it's scrolled
  // to the top. One with Cancel and Save can't, so a stray swipe never loses what was typed
  const bodyPulls = open && !done;
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || !bodyPulls) return;
    let start: { x: number; y: number } | null = null;
    const down = (e: TouchEvent) => {
      const target = e.target as Element;
      let free = e.touches.length === 1 && !target.closest(OWN_DRAG);
      for (let el: Element | null = target; free && el && el !== body.parentElement; el = el.parentElement) {
        if (el.scrollTop > 0) free = false;
      }
      start = free ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const { clientX: x, clientY: y } = e.touches[0];
      if (!pullRef.current) {
        const by = y - start.y;
        const across = Math.abs(x - start.x);
        if (by < 0 || across > Math.max(8, by) || e.touches.length > 1) {
          start = null;
          return;
        }
        if (by < 6 || across > by || !grab(y)) return;
      }
      if (e.cancelable) e.preventDefault();
      drag(y);
    };
    const up = (e: TouchEvent) => {
      start = null;
      letGo(e.type === "touchcancel");
    };
    body.addEventListener("touchstart", down, { passive: true });
    body.addEventListener("touchmove", move, { passive: false });
    body.addEventListener("touchend", up);
    body.addEventListener("touchcancel", up);
    return () => {
      body.removeEventListener("touchstart", down);
      body.removeEventListener("touchmove", move);
      body.removeEventListener("touchend", up);
      body.removeEventListener("touchcancel", up);
    };
  }, [bodyPulls, grab, drag, letGo]);

  const pullable = {
    onPointerDown: pull,
    onPointerMove: pull,
    onPointerUp: pull,
    onPointerCancel: pull,
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label={photoCover ? title : undefined}
      aria-labelledby={photoCover ? undefined : titleId}
      className="troupe-sheet"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      {...({ closedby: "any" } as Record<string, string>)}
    >
      {(open || exiting) && <div ref={panelRef} className="popup">
        <header
          className={`winter sheet-cover ${photoCover ? "on-photo" : ""}`}
        >
          <div className="pull" aria-hidden="true" {...pullable}>
            <i />
          </div>
          <div className="cover-bar">
            {done ? (
              <button
                type="button"
                className="sheet-cancel"
                onClick={() => dialogRef.current?.close()}
              >
                Cancel
              </button>
            ) : (
              <IconButton
                icon={X}
                label="Close"
                onClick={() => dialogRef.current?.close()}
              />
            )}
            <div className="cover-title" {...pullable}>
              {!photoCover && (
                <>
                  <h2 id={titleId}>{title}</h2>
                  {subtitle && <p>{subtitle}</p>}
                </>
              )}
            </div>
            <div className="cover-end">
              {actions}
              {done}
            </div>
          </div>
          {cover}
        </header>
        <div ref={bodyRef} className={photoCover ? "sheet-body sheet-flush" : "sheet-body"}>
          {children}
        </div>
        {notice && (
          <div className="form-alert" role="status">
            {notice}
          </div>
        )}
        {footer && <footer className="winter sheet-footer">{footer}</footer>}
      </div>}
    </dialog>
  );
}
