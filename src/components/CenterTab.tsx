"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Clapperboard, QrCode } from "@/components/icons";
import { fadePopover, swallowClick } from "@/lib/motion";
import type { CenterSlot } from "@/lib/use-center-tab";

const HOLD_MS = 280;
const DRAG_PX = 8;
const SLIP_PX = 24;
const HIT_PAD = 12;

interface CenterTabProps {
  /** Which item is shown in the bar right now (always "reels" while Reels is open) */
  shown: CenterSlot;
  active: boolean;
  onSelect: (slot: CenterSlot) => void;
  onSwap: (next: CenterSlot) => void;
  onNudge: () => void;
}

const isWide = () => typeof window !== "undefined" && window.matchMedia("(min-width: 900px)").matches;

export function CenterTab({ shown, active, onSelect, onSwap, onNudge }: CenterTabProps) {
  const other: CenterSlot = shown === "reels" ? "passes" : "reels";
  const btnRef = useRef<HTMLButtonElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const pillBtnRef = useRef<HTMLButtonElement>(null);

  const [open, setOpen] = useState(false);
  const [hot, setHot] = useState(false);
  const [side, setSide] = useState<"top" | "right">("top");
  const [shortcut, setShortcut] = useState("ArrowUp");

  const pressRef = useRef<{
    pointerId: number;
    downAt: number;
    startX: number;
    startY: number;
    openedX: number;
    openedY: number;
    timer: ReturnType<typeof setTimeout> | null;
    opened: boolean;
    movedAfterOpen: boolean;
    hot: boolean;
  } | null>(null);

  useEffect(() => {
    const sync = () => setShortcut(isWide() ? "ArrowRight" : "ArrowUp");
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);

  const positionPill = useCallback(() => {
    const btn = btnRef.current;
    const pill = pillRef.current;
    if (!btn || !pill) return;
    const rect = btn.getBoundingClientRect();
    if (isWide()) {
      setSide("right");
      pill.style.left = `${Math.round(rect.right + 14)}px`;
      pill.style.top = `${Math.round(rect.top + rect.height / 2)}px`;
      pill.style.bottom = "auto";
      pill.style.transform = "translateY(-50%)";
    } else {
      setSide("top");
      const bottom = Math.round(window.innerHeight - rect.top + 22);
      pill.style.left = `${Math.round(rect.left + rect.width / 2)}px`;
      pill.style.top = "auto";
      pill.style.bottom = `${bottom}px`;
      pill.style.transform = "translateX(-50%)";
    }
  }, []);

  const closePill = useCallback(() => {
    const pill = pillRef.current;
    if (pill?.matches(":popover-open")) {
      fadePopover(pill);
      try {
        pill.hidePopover();
      } catch {
        // already closed
      }
    }
    setOpen(false);
    setHot(false);
  }, []);

  const openPill = useCallback(() => {
    const pill = pillRef.current;
    if (!pill) return;
    positionPill();
    if (!pill.matches(":popover-open")) {
      try {
        pill.showPopover();
      } catch {
        // fallback if popover unsupported
      }
    }
    setOpen(true);
  }, [positionPill]);

  const chooseOther = useCallback(() => {
    closePill();
    onSwap(other);
    onNudge();
  }, [closePill, onSwap, other, onNudge]);

  const overPill = useCallback((x: number, y: number): boolean => {
    const target = pillBtnRef.current;
    if (!target) return false;
    const r = target.getBoundingClientRect();
    return (
      x >= r.left - HIT_PAD &&
      x <= r.right + HIT_PAD &&
      y >= r.top - HIT_PAD &&
      y <= r.bottom + HIT_PAD
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (pillRef.current?.contains(target) || btnRef.current?.contains(target)) return;
      closePill();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closePill();
        btnRef.current?.focus();
      }
    };
    const onResize = () => positionPill();
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open, closePill, positionPill]);

  function onPointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    if (e.button === 2) return;
    const p = {
      pointerId: e.pointerId,
      downAt: Date.now(),
      startX: e.clientX,
      startY: e.clientY,
      openedX: e.clientX,
      openedY: e.clientY,
      timer: null as ReturnType<typeof setTimeout> | null,
      opened: false,
      movedAfterOpen: false,
      hot: false,
    };
    p.timer = setTimeout(() => {
      if (pressRef.current !== p) return;
      p.opened = true;
      p.openedX = p.startX;
      p.openedY = p.startY;
      openPill();
      navigator.vibrate?.(6);
    }, HOLD_MS);
    pressRef.current = p;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events
    }
  }

  function onPointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const p = pressRef.current;
    if (!p || p.pointerId !== e.pointerId) return;
    const dx = e.clientX - p.startX;
    const dy = e.clientY - p.startY;

    const draggedTowardsPill = isWide() ? dx >= DRAG_PX : dy <= -DRAG_PX;
    if (!p.opened && draggedTowardsPill) {
      if (p.timer) clearTimeout(p.timer);
      p.timer = null;
      p.opened = true;
      p.openedX = e.clientX;
      p.openedY = e.clientY;
      openPill();
    }

    if (p.opened) {
      if (Math.hypot(e.clientX - p.openedX, e.clientY - p.openedY) >= DRAG_PX) {
        p.movedAfterOpen = true;
      }
      const nowHot = overPill(e.clientX, e.clientY);
      if (nowHot !== p.hot) {
        p.hot = nowHot;
        setHot(nowHot);
        if (nowHot) navigator.vibrate?.(8);
      }
    }
  }

  function finishPress(e: ReactPointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const p = pressRef.current;
    if (!p || p.pointerId !== e.pointerId) return;
    if (p.timer) clearTimeout(p.timer);
    pressRef.current = null;

    if (!p.opened) return;
    if (cancelled) {
      closePill();
      return;
    }

    const elapsed = Date.now() - p.downAt;
    const dist = Math.hypot(e.clientX - p.startX, e.clientY - p.startY);
    const over = p.hot || overPill(e.clientX, e.clientY);

    if (over) {
      swallowClick(150);
      chooseOther();
      return;
    }

    // A quick small slip shouldn't cancel a normal tap on the tab
    if (elapsed < HOLD_MS && dist < SLIP_PX) {
      closePill();
      return;
    }

    swallowClick(150);
    if (!p.movedAfterOpen) {
      // Hold and release without moving leaves the pill open to tap
      pillBtnRef.current?.focus();
    } else {
      closePill();
    }
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLButtonElement>) {
    if (e.key === shortcut) {
      e.preventDefault();
      openPill();
      requestAnimationFrame(() => pillBtnRef.current?.focus());
    }
  }

  const ShownIcon = shown === "passes" ? QrCode : Clapperboard;
  const OtherIcon = other === "passes" ? QrCode : Clapperboard;
  const shownLabel = shown === "passes" ? "Passes" : "Reels";
  const otherLabel = other === "passes" ? "Passes" : "Reels";

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="nav-center"
        data-tab={shown}
        aria-current={active ? "page" : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-keyshortcuts={shortcut}
        onContextMenu={(e) => {
          e.preventDefault();
          openPill();
          requestAnimationFrame(() => pillBtnRef.current?.focus());
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finishPress(e, false)}
        onPointerCancel={(e) => finishPress(e, true)}
        onKeyDown={onKeyDown}
        onClick={() => {
          if (open) {
            closePill();
            return;
          }
          if (active) onNudge();
          onSelect(shown);
        }}
      >
        <ShownIcon aria-hidden="true" />
        <span>{shownLabel}</span>
      </button>

      <div
        ref={pillRef}
        popover="manual"
        className="center-pill"
        data-side={side}
        role="menu"
        aria-label={`Switch to ${otherLabel}`}
      >
        <button
          ref={pillBtnRef}
          type="button"
          role="menuitem"
          className="center-pill-btn"
          data-hot={hot ? "true" : undefined}
          onClick={chooseOther}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              closePill();
              btnRef.current?.focus();
            }
          }}
        >
          <OtherIcon aria-hidden="true" />
          <span>{otherLabel}</span>
        </button>
      </div>
    </>
  );
}
