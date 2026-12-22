"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CalendarPlus, Check, ChevronDown } from "lucide-react";
import type { TripDay } from "@/types/trip";

interface ScheduleDayButtonProps {
  days: TripDay[];
  scheduledDayIds?: string[];
  onSelectDay: (dayId: string) => void;
  label?: string;
  size?: "sm" | "md";
  variant?: "primary" | "subtle";
  fullWidth?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return "";
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function ScheduleDayButton({
  days,
  scheduledDayIds = [],
  onSelectDay,
  label,
  size = "md",
  variant = "primary",
  fullWidth = false,
  disabled = false,
  ariaLabel,
}: ScheduleDayButtonProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    placement: "bottom" | "top";
  }>({ top: 0, left: 0, placement: "bottom" });

  const scheduledSet = new Set(scheduledDayIds);
  const scheduledDayNums = days
    .filter((d) => scheduledSet.has(d.id))
    .map((d) => d.dayNumber);

  const computedLabel =
    label ??
    (scheduledDayNums.length === 1
      ? `Day ${scheduledDayNums[0]}`
      : scheduledDayNums.length > 1
        ? `Add Day (${scheduledDayNums.length})`
        : days.length === 1
          ? `Day ${days[0].dayNumber}`
          : "Add to Day");

  const supportsPopover = () =>
    typeof window !== "undefined" &&
    typeof HTMLElement !== "undefined" &&
    typeof HTMLElement.prototype.showPopover === "function";

  function positionMenu() {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuWidth = 224;
    const estHeight = Math.min(280, days.length * 44 + 44);
    const spaceBelow = vh - rect.bottom;
    const placement: "bottom" | "top" =
      spaceBelow < estHeight + 16 && rect.top > estHeight + 16 ? "top" : "bottom";

    const top =
      placement === "bottom"
        ? Math.min(vh - 16, rect.bottom + 6)
        : Math.max(8, rect.top - estHeight - 6);

    const idealLeft = rect.right - menuWidth;
    const left = Math.max(8, Math.min(vw - menuWidth - 8, idealLeft));

    setCoords({ top, left, placement });
  }

  function closeMenu() {
    const pop = popoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
    if (pop && supportsPopover()) {
      try {
        if (pop.matches(":popover-open")) {
          pop.hidePopover?.();
        }
      } catch {
        // ignore
      }
    }
    setOpen(false);
  }

  function handleTriggerClick(e: React.MouseEvent) {
    e.stopPropagation();
    if (disabled || days.length === 0) return;
    if (days.length === 1) {
      onSelectDay(days[0].id);
      return;
    }

    if (open) {
      closeMenu();
      return;
    }

    positionMenu();
    setOpen(true);

    const pop = popoverRef.current as (HTMLDivElement & { showPopover?: () => void }) | null;
    if (pop && supportsPopover()) {
      requestAnimationFrame(() => {
        try {
          if (!pop.matches(":popover-open")) {
            pop.showPopover?.();
          }
        } catch {
          // fallback stays rendered
        }
      });
    }
  }

  // Sync open state when native popover light-dismisses (Escape / outside click)
  useEffect(() => {
    const pop = popoverRef.current;
    if (!pop) return;
    const onToggle = (ev: Event) => {
      const toggleEv = ev as Event & { newState?: string };
      if (toggleEv.newState === "closed") {
        setOpen(false);
      } else if (toggleEv.newState === "open") {
        setOpen(true);
      }
    };
    pop.addEventListener("toggle", onToggle);
    return () => pop.removeEventListener("toggle", onToggle);
  }, []);

  // Close on scroll or resize so the fixed menu never floats detached
  useEffect(() => {
    if (!open) return;
    const handleScrollOrResize = () => closeMenu();
    const handlePointerDownOutside = (e: PointerEvent) => {
      if (supportsPopover()) return;
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!supportsPopover() && e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    document.addEventListener("pointerdown", handlePointerDownOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
      document.removeEventListener("pointerdown", handlePointerDownOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const sizeClasses =
    size === "sm"
      ? "px-2.5 py-1.5 text-[11px] rounded-xl gap-1"
      : "px-3 py-2 text-xs rounded-xl gap-1.5";

  const variantClasses =
    variant === "primary"
      ? "bg-teal-700 text-white hover:bg-teal-800 shadow-2xs"
      : "border border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100";

  const useNativePopover = supportsPopover();

  return (
    <div className={fullWidth ? "w-full" : "inline-flex"}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled || days.length === 0}
        aria-haspopup={days.length > 1 ? "menu" : undefined}
        aria-expanded={days.length > 1 ? open : undefined}
        aria-controls={days.length > 1 ? menuId : undefined}
        aria-label={ariaLabel ?? (days.length > 1 ? `${computedLabel} — choose day` : computedLabel)}
        onClick={handleTriggerClick}
        className={`inline-flex items-center justify-center font-bold transition disabled:opacity-60 whitespace-nowrap ${sizeClasses} ${variantClasses} ${
          fullWidth ? "w-full" : ""
        }`}
      >
        <CalendarPlus className={size === "sm" ? "h-3 w-3 shrink-0" : "h-3.5 w-3.5 shrink-0"} aria-hidden="true" />
        <span>{computedLabel}</span>
        {days.length > 1 && (
          <ChevronDown
            className={`${size === "sm" ? "h-3 w-3" : "h-3.5 w-3.5"} shrink-0 opacity-85 transition-transform ${
              open ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
        )}
      </button>

      {days.length > 1 && (
        <div
          ref={popoverRef}
          id={menuId}
          role="menu"
          aria-label="Choose a day to add this place"
          {...(useNativePopover
            ? ({ popover: "auto" } as Record<string, string>)
            : {})}
          style={{
            position: "fixed",
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            width: "224px",
            zIndex: 9999,
          }}
          className={`troupe-day-popover ${
            !useNativePopover && !open ? "hidden" : ""
          }`}
        >
          <div className="rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl ring-1 ring-slate-900/5">
            <div className="px-2.5 pb-1 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Add to day
            </div>
            <div className="max-h-60 overflow-y-auto space-y-0.5">
              {days.map((day) => {
                const isScheduled = scheduledSet.has(day.id);
                const shortDate = formatShortDate(day.date);
                return (
                  <button
                    key={day.id}
                    type="button"
                    role="menuitem"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeMenu();
                      onSelectDay(day.id);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                      isScheduled
                        ? "bg-teal-50/90 text-teal-900 hover:bg-teal-100/80"
                        : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold whitespace-nowrap">
                          Day {day.dayNumber}
                        </span>
                        {shortDate && (
                          <span className="text-[10px] font-medium text-slate-400">
                            {shortDate}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[11px] text-slate-500">
                        {day.city}
                      </p>
                    </div>
                    {isScheduled && (
                      <span
                        title="Already scheduled on this day"
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-600 text-white"
                      >
                        <Check className="h-3 w-3" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
