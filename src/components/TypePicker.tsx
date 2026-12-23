"use client";

import { useRef } from "react";
import { ChevronDown } from "lucide-react";
import { CATEGORY_STYLE } from "@/lib/trip-helpers";
import type { PlaceCategory } from "@/types/trip";

const TYPES = Object.keys(CATEGORY_STYLE) as PlaceCategory[];

/** The color a type has in the schedule and the budget. */
export function TypeDot({ type }: { type: PlaceCategory }) {
  return <i className="type-dot" data-category={type} aria-hidden="true" />;
}

/** A row that opens to every type with its color, and closes on a choice. */
export function TypePicker({
  value,
  onChange,
}: {
  value: PlaceCategory;
  onChange: (type: PlaceCategory) => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={ref} className="more type-picker">
      <summary>
        Type
        <span>
          <TypeDot type={value} />
          {CATEGORY_STYLE[value].label}
        </span>
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="type-options" role="group" aria-label="Type">
        {TYPES.map((type) => (
          <button
            key={type}
            type="button"
            aria-pressed={type === value}
            onClick={() => {
              onChange(type);
              if (ref.current) ref.current.open = false;
            }}
          >
            <TypeDot type={type} />
            {CATEGORY_STYLE[type].label}
          </button>
        ))}
      </div>
    </details>
  );
}
