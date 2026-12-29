"use client";

import { growInto } from "@/lib/flight";
import { calm } from "@/lib/motion";
import { useCallback, useEffect, useId, useReducer, useRef, useState } from "react";
import { X } from "lucide-react";
import { IconButton } from "@/components/Shell";
import type { CardTint } from "@/lib/wallet";

interface ModalSheetProps {
  open: boolean;
  onClose: () => void;
  /** Runs instead of closing when Cancel or Close is tapped in a nested step */
  onBack?: () => void;
  title: string;
  subtitle?: string;
  /** Buttons at the top right */
  actions?: React.ReactNode;
  /** A warning kept in view above the footer */
  notice?: React.ReactNode;
  /** The button that finishes the job, top right. Close then reads Cancel */
  done?: React.ReactNode;
  /** Forms with their own save controls can protect a draft explicitly. */
  dirty?: boolean;
  /** Stays in reach below the scrolling content */
  footer?: React.ReactNode;
  /** The sheet's main choice, under the title */
  cover?: React.ReactNode;
  /** The content opens with a photo that takes the cover's place, and shows the title itself */
  photoCover?: boolean;
  /** The whole sheet in one colour, under content that shows the title itself */
  tint?: CardTint;
  children: React.ReactNode;
}

/** Let go this far down, or flicked this fast (px per ms), and the sheet leaves */
const DISMISS_PX = 90;
const FLICK = 0.45;
/** How far a sheet with something typed gives before it holds */
const HOLD_PX = 28;
/** Drags that start on these are theirs, not the sheet's */
const OWN_DRAG = 'input, textarea, select, [role="slider"], [role="menu"], .filter-bar, .maplibregl-map';

/** On a wide screen it's a centred dialog, not a bottom sheet */
const wide = () => matchMedia("(min-width: 640px)").matches;
const LEAVE_MS = 240;

/** What had the focus before each sheet opened, nearest first */
const openedFrom = new WeakMap<Element, Element[]>();
function rememberFocus(dialog: HTMLDialogElement) {
  const el = document.activeElement;
  // Opened out of another sheet, which may be gone by the time this one closes
  const under = el?.closest("dialog") ?? document.querySelector("dialog[data-closing]");
  const before = (under && under !== dialog && openedFrom.get(under)) || [];
  openedFrom.set(dialog, el && el !== document.body ? [el, ...before] : before);
}
/** The browser gives the focus back itself, unless what had it went away with another sheet */
function returnFocus(dialog: HTMLDialogElement) {
  if (document.activeElement !== document.body || document.querySelector("dialog[open]")) return;
  const to = openedFrom.get(dialog)?.find((el) => el.isConnected && !el.closest("dialog:not([open])"));
  (to as HTMLElement | undefined)?.focus({ preventScroll: true });
}

/** Closes the sheet around an element once its job is done, for sheets whose parent removes them on close */
export function dismissSheet(inside: Element) {
  inside.closest("dialog")?.dispatchEvent(new CustomEvent("cancel", { cancelable: true }));
}

export function ModalSheet(props: ModalSheetProps) {
  const { open, onClose } = props;
  const [exiting, setExiting] = useState(false);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  /** Set while the sheet is on its way out */
  const leavingRef = useRef<{ motion: Animation; timer: number } | null>(null);
  // A sheet on its way out keeps the words it had, though what it was about may already be gone
  const shownRef = useRef(props);
  if (open && !leavingRef.current) shownRef.current = props;
  const { title, subtitle, actions, notice, done, dirty, footer, cover, photoCover = false, tint, children } =
    open || exiting ? shownRef.current : props;
  const onBackRef = useRef(props.onBack);
  onBackRef.current = props.onBack;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const toldRef = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  /** Something was typed into a sheet with Cancel and Save, so only those two may close it */
  const typedRef = useRef(false);
  if (dirty !== undefined) typedRef.current = dirty;
  const [holdMessage, setHoldMessage] = useState(false);
  const holdTimer = useRef<number | undefined>(undefined);
  const pullRef = useRef<{ from: number; by: number; at: number; speed: number } | null>(null);

  const tellParent = useCallback(() => {
    if (toldRef.current) return;
    toldRef.current = true;
    onCloseRef.current();
  }, []);

  /** Puts everything the exit changed back */
  const settle = useCallback(() => {
    const dialog = dialogRef.current;
    const panel = panelRef.current;
    clearTimeout(leavingRef.current?.timer);
    leavingRef.current?.motion.cancel();
    leavingRef.current = null;
    if (dialog) {
      delete dialog.dataset.closing;
      dialog.style.removeProperty("--leave");
      dialog.style.removeProperty("--pulled");
    }
    if (panel) {
      panel.inert = false;
      panel.style.transition = "";
      panel.style.transform = "";
    }
  }, []);

  /**
   * Plays the exit while the dialog is still open, and closes it after. Safari can't keep a closed
   * dialog on top of the page (it has no `overlay`), so there a CSS exit is never seen.
   * `speed` is the finger's, in px per ms, and the sheet carries on from it.
   */
  const leave = useCallback((speed = 0) => {
    const dialog = dialogRef.current;
    const panel = panelRef.current;
    if (!dialog?.open || leavingRef.current) return;
    if (!panel || calm()) return dialog.close();
    const { transform, opacity } = getComputedStyle(panel);
    const centred = wide();
    const end = centred ? 10 : panel.offsetHeight + 12;
    const rest = Math.max(1, end - new DOMMatrix(transform).m42);
    const ms = centred ? 180 : speed > 0 ? Math.min(LEAVE_MS, Math.max(140, (1.3 * rest) / speed)) : LEAVE_MS;
    const slope = Math.min(1, (0.3 * speed * ms) / rest);
    // Nothing on it can be tapped or typed in any more, and the keyboard goes with it
    panel.inert = true;
    dialog.dataset.closing = "";
    dialog.style.setProperty("--leave", `${ms}ms`);
    const motion = panel.animate(
      [
        { transform, opacity },
        { transform: `translateY(${end}px)`, opacity: centred ? 0 : opacity },
      ],
      { duration: ms, easing: `cubic-bezier(0.3, ${slope}, 0.7, 1)`, fill: "forwards" }
    );
    // A timer, because animations stand still while the page is in the background
    leavingRef.current = { motion, timer: window.setTimeout(() => dialog.close(), ms) };
  }, []);
  useEffect(() => () => {
    clearTimeout(leavingRef.current?.timer);
    clearTimeout(holdTimer.current);
  }, []);

  /** Gives a little and comes back, so a stray tap outside doesn't lose what was typed */
  const nudge = useCallback(() => {
    if (leavingRef.current) return;
    setHoldMessage(true);
    clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(() => setHoldMessage(false), 3200);
    if (calm()) return;
    panelRef.current?.animate(
      [{ transform: "none" }, { transform: "translateY(10px)", offset: 0.3 }, { transform: "none" }],
      { duration: 320, easing: "cubic-bezier(0.32, 0.72, 0, 1)" }
    );
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setExiting(true);
      toldRef.current = false;
      setHoldMessage(false);
      const panel = panelRef.current;
      if (leavingRef.current) {
        const { transform, opacity } = panel ? getComputedStyle(panel) : { transform: "none", opacity: "1" };
        settle();
        redraw();
        // Opened again on its way out: it turns around where it is
        if (dialog.open && !calm())
          panel?.animate([{ transform, opacity }, { transform: "none", opacity: 1 }], {
            duration: 300,
            easing: "cubic-bezier(0.32, 0.72, 0, 1)",
          });
      }
      if (dialog.open) return;
      delete dialog.dataset.tried;
      typedRef.current = Boolean(dirty);
      rememberFocus(dialog);
      dialog.showModal();
      const picture = photoCover && dialog.querySelector<HTMLElement>(".photo-track");
      if (picture) growInto(dialog, picture);
    } else if (dialog.open) {
      leave();
      // The parent closed it, so it needn't wait to hear so
      tellParent();
    } else setExiting(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      // The event comes late. By then the sheet may be open again, and should stay open
      if (dialog.open) return;
      dialog.returnValue = "";
      settle();
      returnFocus(dialog);
      // The content's DOM and effects go once the sheet is out of sight
      setExiting(false);
      tellParent();
    };

    // Escape, or a tap outside. A file picker inside the sheet sends one too, which isn't ours
    const handleCancel = (e: Event) => {
      if (e.target !== dialog || !e.cancelable) return;
      e.preventDefault();
      // From dismissSheet, what was typed is already saved
      if (typedRef.current && !(e instanceof CustomEvent)) nudge();
      else leave();
    };

    // Fields turn red once saving was tried, not before anything is filled in
    const handleInvalid = () => {
      dialog.dataset.tried = "";
    };

    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("invalid", handleInvalid, true);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("invalid", handleInvalid, true);
    };
  }, [leave, nudge, settle, tellParent]);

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
      if (typedRef.current) nudge();
      else leave();
    }
    pressedOutsideRef.current = false;
  };

  const grab = useCallback((y: number) => {
    const panel = panelRef.current;
    // Only a bottom sheet pulls down
    if (!panel || leavingRef.current || wide()) return false;
    pullRef.current = { from: y, by: 0, at: performance.now(), speed: 0 };
    panel.style.transition = "none";
    return true;
  }, []);

  const drag = useCallback((y: number) => {
    const panel = panelRef.current;
    const pull = pullRef.current;
    if (!panel || !pull || leavingRef.current) return;
    const pulled = Math.max(0, y - pull.from);
    const by = typedRef.current ? HOLD_PX * (1 - Math.exp(-pulled / 90)) : pulled;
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
    // A finger that stopped before letting go isn't flicking
    const speed = performance.now() - pull.at > 80 ? 0 : pull.speed;
    const leaves = typedRef.current ? false : speed > FLICK ? pull.by > 12 : pull.by > DISMISS_PX && speed > -FLICK;
    if (!cancelled && leaves) return leave(Math.max(0, speed));
    // A sheet already closed by something else goes on leaving from where it is
    if (leavingRef.current) return;
    panel.style.transition = "";
    panel.style.transform = "";
    dialogRef.current?.style.removeProperty("--pulled");
  }, [leave]);

  function pull(e: React.PointerEvent) {
    if (!e.isPrimary) return;
    if (e.type === "pointerdown") {
      if (e.button !== 0) return;
      if (grab(e.clientY)) e.currentTarget.setPointerCapture(e.pointerId);
    } else if (e.type === "pointermove") drag(e.clientY);
    else letGo(e.type === "pointercancel");
  }

  // A sheet that only shows something can be pulled down from anywhere, once it's scrolled
  // to the top. One with Cancel and Save can't, so a stray swipe never loses what was typed
  const bodyPulls = open && !done && !dirty;
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || !bodyPulls) return;
    let start: { x: number; y: number } | null = null;
    const down = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        start = null;
        letGo(true);
        return;
      }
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
      {(open || exiting) && <div
        ref={panelRef}
        className="popup"
        data-tinted={tint ? "" : undefined}
        style={tint && ({ "--card": tint.bg, "--card-ink": tint.ink } as React.CSSProperties)}
        onInput={() => {
          if (dirty === undefined) typedRef.current = Boolean(done);
          setHoldMessage(false);
        }}
      >
        <header
          className={`winter sheet-cover ${photoCover ? "on-photo" : ""}`}
        >
          <div className="pull" aria-hidden="true" {...pullable}>
            <i />
          </div>
          <div className="cover-bar">
            {done || dirty ? (
              <button
                type="button"
                className="sheet-cancel"
                onClick={() => (onBackRef.current ? onBackRef.current() : leave())}
              >
                Cancel
              </button>
            ) : (
              <IconButton
                icon={X}
                label="Close"
                onClick={() => (onBackRef.current ? onBackRef.current() : leave())}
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
        {(notice || (holdMessage && typedRef.current)) && (
          <div className="form-alert" role="status">
            {notice}
            {holdMessage && typedRef.current && <p>Use Cancel to discard your changes.</p>}
          </div>
        )}
        {footer && <footer className="winter sheet-footer">{footer}</footer>}
      </div>}
    </dialog>
  );
}
