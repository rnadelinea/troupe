"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { CalendarMinus, Check, ChevronDown } from "lucide-react";
import { CalendarPlus } from "@/components/icons";
import { fadePopover } from "@/lib/motion";
import { formatDayShortDate } from "@/lib/trip-helpers";
import type { TripDay } from "@/types/trip";

interface ScheduleDayButtonProps {
  days: TripDay[];
  scheduledDayIds?: string[];
  onSelectDay: (dayId: string) => void;
  /** Tapping a checked day takes the place off it */
  onRemoveDay?: (dayId: string) => void;
  label?: string;
  size?: "sm" | "md";
  variant?: "primary" | "subtle";
  fullWidth?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  iconOnly?: boolean;
}

export function ScheduleDayButton({
  days,
  scheduledDayIds = [],
  onSelectDay,
  onRemoveDay,
  label,
  size = "md",
  variant = "primary",
  fullWidth = false,
  disabled = false,
  ariaLabel,
  iconOnly = false,
}: ScheduleDayButtonProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const [open, setOpen] = useState(false);
  const wasOpen = useRef(false);
  const scheduledSet = new Set(scheduledDayIds);
  const scheduledDates = days.filter((d) => scheduledSet.has(d.id)).map((d) => formatDayShortDate(d.date));
  const singleRemoval = days.length === 1 && scheduledDates.length > 0 && Boolean(onRemoveDay);
  const computedLabel = label ?? (singleRemoval
    ? "Remove from plan"
    : scheduledDates.length === 1
      ? `Planned ${scheduledDates[0]}`
      : scheduledDates.length > 1 ? `Planned ${scheduledDates.length} days` : "Add to plan");
  const useNativePopover = typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;

  function positionMenu() {
    const menu = popoverRef.current;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!menu || !rect) return;
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const width = viewport?.width ?? window.innerWidth;
    const height = viewport?.height ?? window.innerHeight;
    const menuWidth = Math.min(224, width - 16);
    const above = rect.top - top - 14;
    const below = top + height - rect.bottom - 14;
    const up = below < Math.min(250, days.length * 44 + 10) && above > below;
    menu.style.top = `${up ? rect.top - 6 : rect.bottom + 6}px`;
    menu.style.left = `${Math.max(left + 8, Math.min(left + width - menuWidth - 8, rect.right - menuWidth))}px`;
    menu.style.width = `${menuWidth}px`;
    menu.style.transform = up ? "translateY(-100%)" : "";
    menu.style.transformOrigin = up ? "100% 100%" : "100% 0";
    menu.style.setProperty("--menu-space", `${Math.max(44, (up ? above : below) - 10)}px`);
  }

  function closeMenu(restoreFocus = false) {
    const menu = popoverRef.current;
    if (useNativePopover && menu?.matches(":popover-open")) menu.hidePopover();
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }

  function chooseDay(dayId: string) {
    if (scheduledSet.has(dayId) && onRemoveDay) onRemoveDay(dayId);
    else onSelectDay(dayId);
  }

  function handleTriggerClick(e: React.MouseEvent) {
    e.stopPropagation();
    if (disabled || !days.length) return;
    if (days.length === 1) return chooseDay(days[0].id);
    if (open || (e.detail !== 0 && wasOpen.current)) return closeMenu();
    setOpen(true);
  }

  useLayoutEffect(() => {
    if (!open) return;
    const menu = popoverRef.current;
    if (!menu || disabled) return closeMenu();
    positionMenu();
    if (useNativePopover && !menu.matches(":popover-open")) menu.showPopover();
    const first = menu.querySelector<HTMLElement>('[aria-checked="true"]') ?? menu.querySelector("button");
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: "nearest" });

    const onScroll = (e: Event) => {
      // Long trips scroll inside the menu. Only a moving anchor closes it.
      if (e.target === document || (e.target instanceof Element && e.target.contains(triggerRef.current))) closeMenu();
    };
    const outside = (e: PointerEvent) => {
      if (useNativePopover) return;
      const target = e.target as Node;
      if (!triggerRef.current?.contains(target) && !menu.contains(target)) closeMenu();
    };
    const viewport = window.visualViewport;
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", positionMenu);
    viewport?.addEventListener("resize", positionMenu);
    document.addEventListener("pointerdown", outside);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", positionMenu);
      viewport?.removeEventListener("resize", positionMenu);
      document.removeEventListener("pointerdown", outside);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, days.length, disabled, useNativePopover]);

  function handleMenuKey(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return closeMenu(true);
    }
    if (e.key === "Tab") return closeMenu(true);
    const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const index = {
      ArrowDown: (at + 1) % items.length,
      ArrowUp: (at + items.length - 1) % items.length,
      Home: 0,
      End: items.length - 1,
    }[e.key];
    if (index === undefined) return;
    e.preventDefault();
    items[index]?.focus();
  }

  return (
    <div className={fullWidth ? "min-w-0 flex-1" : "inline-flex"}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled || days.length === 0}
        aria-haspopup={days.length > 1 ? "menu" : undefined}
        aria-expanded={days.length > 1 ? open : undefined}
        aria-controls={days.length > 1 ? menuId : undefined}
        aria-label={ariaLabel ?? (days.length > 1 ? `${computedLabel}, choose a day` : computedLabel)}
        onPointerDown={() => { wasOpen.current = open; }}
        onClick={handleTriggerClick}
        onKeyDown={(e) => {
          if (days.length > 1 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={iconOnly ? "icon-button" : `${variant === "primary" ? "primary" : "secondary"} whitespace-nowrap ${
          size === "sm" ? "min-h-9 px-2.5 text-xs" : ""
        } ${fullWidth ? "w-full" : ""}`}
      >
        {singleRemoval ? <CalendarMinus aria-hidden="true" /> : <CalendarPlus aria-hidden="true" />}
        {!iconOnly && <span>{computedLabel}</span>}
        {!iconOnly && days.length > 1 && (
          <ChevronDown
            className={`shrink-0 transition-transform ${
              open ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
        )}
      </button>

      {days.length > 1 && (
        <div
          ref={popoverRef}
          onBeforeToggle={(e) => e.newState === "closed" && fadePopover(e.currentTarget)}
          onToggle={(e) => setOpen(e.newState === "open")}
          onKeyDown={handleMenuKey}
          id={menuId}
          role="menu"
          aria-label={onRemoveDay ? "Choose days for this place" : "Choose a day to add this place"}
          {...(useNativePopover
            ? ({ popover: "auto" } as Record<string, string>)
            : {})}
          style={{ position: "fixed", zIndex: 9999 }}
          className={`troupe-day-popover ${
            !useNativePopover && !open ? "hidden" : ""
          }`}
        >
          <div className="day-menu">
            <div className="day-options">
              {days.map((day) => {
                const isScheduled = scheduledSet.has(day.id);
                const shortDate = formatDayShortDate(day.date);
                return (
                  <button
                    key={day.id}
                    type="button"
                    role={onRemoveDay ? "menuitemcheckbox" : "menuitem"}
                    aria-checked={onRemoveDay ? isScheduled : undefined}
                    tabIndex={-1}
                    disabled={day.locked}
                    onClick={(e) => {
                      e.stopPropagation();
                      closeMenu(true);
                      chooseDay(day.id);
                    }}
                    className="view-item"
                  >
                    {shortDate}
                    <small>{day.locked ? "Locked" : day.city}</small>
                    {isScheduled && (
                      <span className="view-check">
                        <Check aria-hidden="true" />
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
