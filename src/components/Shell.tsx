"use client";

import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import {
  Bookmark,
  CalendarDays,
  Clapperboard,
  Compass,
  Luggage,
  type LucideIcon,
} from "lucide-react";
import type { TripMember } from "@/types/trip";

export type MainTab = "plan" | "explore" | "reels" | "saved" | "trip";

const SECTIONS: Array<[MainTab, string, LucideIcon]> = [
  ["plan", "Plan", CalendarDays],
  ["explore", "Explore", Compass],
  ["reels", "Reels", Clapperboard],
  ["saved", "Saved", Bookmark],
  ["trip", "Trip", Luggage],
];

export const isMainTab = (value: string): value is MainTab =>
  SECTIONS.some(([id]) => id === value);

export function Navigation({
  tab,
  onChange,
}: {
  tab: MainTab;
  onChange: (tab: MainTab) => void;
}) {
  return (
    <nav className="navigation winter" aria-label="Trip">
      {SECTIONS.map(([id, label, Icon]) => (
        <button
          key={id}
          type="button"
          aria-current={id === tab ? "page" : undefined}
          onClick={() => onChange(id)}
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  label: string;
}

export function IconButton({ icon: Icon, label, className = "", ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`icon-button ${className}`}
      {...props}
    >
      <Icon aria-hidden="true" />
    </button>
  );
}

const SYNC_LABEL = {
  local: "saved on this device",
  connecting: "connecting",
  live: "synced",
  error: "sync error, changes saved on this device",
} as const;

export type SyncStatus = keyof typeof SYNC_LABEL;

/** Who you are, with a dot for how the trip is being saved. */
export function AccountButton({
  member,
  needsSignIn,
  sync,
  onClick,
}: {
  member: TripMember;
  needsSignIn: boolean;
  sync: SyncStatus;
  onClick: () => void;
}) {
  const label = `${needsSignIn ? "Sign in" : `Profile: ${member.name}`} (${SYNC_LABEL[sync]})`;
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <span className="account-mark" data-sync={sync}>
        {member.initials}
      </span>
    </button>
  );
}

export function FilterBar<T extends string>({
  label,
  options,
  value,
  onChange,
  children,
}: {
  label: string;
  options: Array<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
  children?: ReactNode;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = barRef.current;
    const chosen = bar?.querySelector<HTMLElement>("[data-pressed]");
    if (!bar || !chosen) return;
    bar.scrollTo({
      left: chosen.offsetLeft - (bar.clientWidth - chosen.offsetWidth) / 2,
    });
  }, [value]);

  return (
    <div ref={barRef} className="filter-bar no-scrollbar relative" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.id === value}
          data-pressed={o.id === value ? "" : undefined}
          onClick={() => onChange(o.id)}
        >
          {o.label}
          {o.id === value && <span className="filter-mark" />}
        </button>
      ))}
      {children}
    </div>
  );
}

/** The inked band at the top of every section but Plan and Reels. */
export function SectionHeader({
  title,
  tools,
  children,
}: {
  title: ReactNode;
  tools: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="guide-top cover-band winter">
      <div className="page-title">
        <h1 className="min-w-0 truncate">{title}</h1>
        <div className="tools">{tools}</div>
      </div>
      {children}
    </header>
  );
}
