"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, Check, Clock, Columns3, ListTree, type LucideIcon } from "lucide-react";

export type PlanView = "day" | "schedule" | "agenda" | "grid";

const VIEWS: Array<{ id: PlanView; label: string; icon: LucideIcon }> = [
  { id: "day", label: "Day", icon: CalendarDays },
  { id: "schedule", label: "Schedule", icon: Clock },
  { id: "agenda", label: "Agenda", icon: ListTree },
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

  function open() {
    const menu = menuRef.current;
    const box = buttonRef.current?.getBoundingClientRect();
    if (!menu || !box) return;
    menu.style.top = `${box.bottom + 2}px`;
    menu.style.right = `${document.documentElement.clientWidth - box.right}px`;
    menu.togglePopover();
    menu.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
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
        className="icon-button"
        aria-haspopup="menu"
        aria-label={`View: ${current.label}`}
        title="Change view"
        onClick={open}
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
              className="view-menu"
              onKeyDown={handleKeys}
            >
              {VIEWS.map(({ id, label, icon: ItemIcon }) => (
                <button
                  key={id}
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
