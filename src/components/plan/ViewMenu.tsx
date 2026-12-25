"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import { fadePopover } from "@/lib/motion";
import { CalendarDays, Clock, Columns3, ListTree, MapFold, type Icon } from "@/components/icons";

export type PlanView = "day" | "schedule" | "agenda" | "map" | "grid";

const VIEWS: Array<{ id: PlanView; label: string; icon: Icon }> = [
  { id: "day", label: "Day", icon: CalendarDays },
  { id: "schedule", label: "Schedule", icon: Clock },
  { id: "agenda", label: "Agenda", icon: ListTree },
  { id: "map", label: "Map", icon: MapFold },
  { id: "grid", label: "All days", icon: Columns3 },
];

/** The icon shows the current view. */
export function ViewMenu({
  value,
  onChange,
}: {
  value: PlanView;
  onChange: (view: PlanView) => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const current = VIEWS.find((v) => v.id === value) ?? VIEWS[0];
  const Icon = current.icon;

  const glowRef = useRef<HTMLSpanElement>(null);
  const wasOpen = useRef(false);

  function show() {
    const menu = menuRef.current;
    const box = buttonRef.current?.getBoundingClientRect();
    if (!menu || !box || menu.matches(":popover-open")) return;
    menu.style.top = `${box.bottom + 2}px`;
    menu.style.right = `${document.documentElement.clientWidth - box.right}px`;
    menu.showPopover();
    menu.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({
      preventScroll: true,
    });
  }

  /** Slide from the icon, or along the open menu, and let go on a view. */
  function startGlide(e: React.PointerEvent<HTMLElement>) {
    wasOpen.current = Boolean(menuRef.current?.matches(":popover-open"));
    if (!e.isPrimary || e.button) return;
    const { pointerId, clientX, clientY } = e;
    const glow = glowRef.current;
    let gliding = false;
    let over: HTMLElement | null = null;

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!gliding && Math.hypot(ev.clientX - clientX, ev.clientY - clientY) < 8) return;
      if (!gliding) {
        gliding = true;
        show();
      }
      const items = [...(menuRef.current?.querySelectorAll<HTMLElement>(".view-item") ?? [])];
      const next =
        items.find((item) => {
          const box = item.getBoundingClientRect();
          return (
            ev.clientY >= box.top &&
            ev.clientY < box.bottom &&
            ev.clientX > box.left - 24 &&
            ev.clientX < box.right + 24
          );
        }) ?? null;
      if (next === over) return;
      over = next;
      if (!glow) return;
      glow.style.opacity = next ? "1" : "0";
      if (next) {
        glow.style.height = `${next.offsetHeight}px`;
        glow.style.transform = `translateY(${next.offsetTop}px)`;
      }
    };
    const stop = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (glow) glow.style.opacity = "0";
      if (!gliding) return;
      const picked = VIEWS.find((v) => v.id === over?.dataset.view);
      menuRef.current?.hidePopover();
      if (ev.type === "pointerup" && picked) onChange(picked.id);
      // The release isn't also a tap
      const swallow = (click: MouseEvent) => {
        click.stopPropagation();
        click.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  function handleKeys(e: React.KeyboardEvent<HTMLDivElement>) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>("button")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + by + items.length) % items.length].focus();
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="icon-button glide"
        aria-haspopup="menu"
        aria-label={`View: ${current.label}`}
        title="Change view"
        onPointerDown={startGlide}
        onClick={(e) => {
          // A tap outside already closed the menu, so a second tap leaves it closed
          if (e.detail === 0 || !wasOpen.current) show();
        }}
      >
        <Icon aria-hidden="true" />
      </button>
      {/* Outside the dark header, or the menu would inherit its white text */}
      {ready &&
        createPortal(
          <div className="winter">
            <div
              ref={menuRef}
              popover="auto"
              role="menu"
              aria-label="Plan view"
              className="view-menu glide"
              onBeforeToggle={(e) => e.newState === "closed" && fadePopover(e.currentTarget)}
              onPointerDown={startGlide}
              onKeyDown={handleKeys}
            >
              <span ref={glowRef} className="view-glow" />
              {VIEWS.map(({ id, label, icon: ItemIcon }) => (
                <button
                  key={id}
                  data-view={id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={id === value}
                  className="view-item"
                  onClick={() => {
                    menuRef.current?.hidePopover();
                    onChange(id);
                  }}
                >
                  <ItemIcon aria-hidden="true" />
                  {label}
                  {id === value && (
                    <span className="view-check">
                      <Check aria-hidden="true" />
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
