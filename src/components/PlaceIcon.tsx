import { useId, type CSSProperties } from "react";
import type { PlaceArt } from "@/lib/plain-art";

export function PlaceIcon({ art }: { art: PlaceArt }) {
  const id = useId().replace(/\W/g, "");
  // One fold per color, lit on the left
  const folds = new Map<string, { name: string; shade: string }>();
  for (const { ink, shade } of art.shapes) {
    if (shade && !folds.has(ink)) folds.set(ink, { name: `${id}-${folds.size}`, shade });
  }
  return (
    <svg className="place-icon" viewBox="0 0 48 48" preserveAspectRatio="xMidYMid meet" aria-hidden="true" style={{ background: art.sky }}>
      {[...folds].map(([ink, { name, shade }]) => (
        <linearGradient key={name} id={name} gradientUnits="userSpaceOnUse" x1="0" x2="48" y1="0" y2="0">
          <stop offset="0.5" stopColor={ink} />
          <stop offset="0.5" stopColor={shade} />
        </linearGradient>
      ))}
      {art.shapes.map(({ ink, shade, d, line, move }, i) => {
        const paint = shade ? `url(#${folds.get(ink)?.name})` : ink;
        return (
          <path
            key={i}
            data-move={move}
            style={{ "--i": i } as CSSProperties}
            pathLength={move === "draw" ? 1 : undefined}
            d={d}
            fill={line ? "none" : paint}
            stroke={paint}
            // The thin stroke on a filled shape takes the edge off its corners
            strokeWidth={line ?? 0.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}
    </svg>
  );
}
