"use client";

import { useMemo, type CSSProperties, type ReactNode } from "react";
import { PassPals } from "@/components/Opening";
import { buildPassCodeModel, CODE_EYES, isPdf417Thin, SLEEPING_CODE } from "@/lib/pass-code";
import type { Season } from "@/lib/season";
import { calm } from "@/lib/motion";
import type { SavedPassCode } from "@/types/trip";

type Code = Pick<SavedPassCode, "label" | "format" | "modules" | "width" | "height">;

/** A saved QR, Aztec, PDF417 or DataMatrix code on white, drawn from its squares so it needs no download. */
export function PassCode({ code }: { code: Code }) {
  const { format, modules, width, height } = code;
  const model = useMemo(
    () => buildPassCodeModel({ format, modules, width, height }),
    [format, modules, width, height]
  );
  const kind = format === "QRCode" ? "QR code" : "Barcode";
  return (
    <span className="code-pad" data-format={format} role="img" aria-label={`${kind} for ${code.label}`}>
      {model ? (
        <svg
          viewBox={`0 0 ${model.vbW} ${model.vbH}`}
          shapeRendering={model.stylizedQr ? "geometricPrecision" : "crispEdges"}
          fill="var(--code-ink, #1b2230)"
        >
          <path fillRule="evenodd" d={model.corners} />
          <path data-eyes fill={CODE_EYES} d={model.eyes} />
          <path d={model.body} />
        </svg>
      ) : (
        <span className="code-hint">This code couldn’t be drawn.</span>
      )}
    </span>
  );
}

const JELLY = "linear(0, 0.5 8%, 1.15 17%, 1.45 25%, 1.3 34%, 0.92 46%, 0.8 54%, 0.88 63%, 1.04 74%, 1.08 81%, 1.02 91%, 1)";

/** Up, over and down again, with weight: a crouch first, a stretch on the way, a squash on landing */
const HOP: Keyframe[] = [
  { translate: "0 0", scale: "1 1", easing: "cubic-bezier(0.3, 0, 0.6, 1)" },
  { translate: "0 4px", scale: "1.12 0.82", offset: 0.17, easing: "cubic-bezier(0.15, 0.7, 0.4, 1)" },
  { translate: "0 -13px", scale: "0.92 1.1", offset: 0.36, easing: "cubic-bezier(0.2, 0.6, 0.5, 1)" },
  { translate: "0 -17px", scale: "1 1", offset: 0.46, easing: "cubic-bezier(0.5, 0, 0.8, 0.5)" },
  { translate: "0 -4px", scale: "0.95 1.07", offset: 0.62, easing: "linear" },
  { translate: "0 3px", scale: "1.13 0.84", offset: 0.71, easing: "cubic-bezier(0.3, 0, 0.4, 1)" },
  { translate: "0 -2px", scale: "0.97 1.04", offset: 0.85, easing: "ease-in-out" },
  { translate: "0 0", scale: "1 1" },
];
const HANDS: Keyframe[] = [
  { translate: "0 0" },
  { translate: "0 0", offset: 0.2, easing: "cubic-bezier(0.15, 0.7, 0.4, 1)" },
  { translate: "0 -21px", offset: 0.45, easing: "cubic-bezier(0.5, 0, 0.8, 0.5)" },
  { translate: "0 1px", offset: 0.7, easing: "ease-out" },
  { translate: "0 0" },
];
/** Eyes squeezed shut with glee at the top */
const SQUINT: Keyframe[] = [
  { scale: "1 1", offset: 0 },
  { scale: "1 1", offset: 0.24 },
  { scale: "1.12 0.3", offset: 0.34 },
  { scale: "1.12 0.3", offset: 0.6 },
  { scale: "1 1", offset: 0.74 },
  { scale: "1 1", offset: 1 },
];
/** A hat or scarf lags behind what it's on */
const TRAIL: Keyframe[] = [
  { translate: "0 0", rotate: "0deg", offset: 0 },
  { translate: "0 1.5px", rotate: "0deg", offset: 0.34 },
  { translate: "0 -3px", rotate: "-4deg", offset: 0.6 },
  { translate: "0 1px", rotate: "3deg", offset: 0.8 },
  { translate: "0 0", rotate: "0deg", offset: 1 },
];

/** The friends watch the finger while it's down */
function watch(card: HTMLElement, x: number, y: number) {
  for (const pal of card.querySelectorAll<HTMLElement>(".pal")) {
    const box = pal.getBoundingClientRect();
    const dx = x - box.x - box.width / 2;
    const dy = y - box.y - box.height / 2;
    const far = Math.hypot(dx, dy) || 1;
    pal.style.setProperty("--look", `${((dx / far) * 5).toFixed(1)}px ${((dy / far) * 4).toFixed(1)}px`);
  }
}
function lookAway(card: HTMLElement) {
  card.querySelectorAll<HTMLElement>(".pal").forEach((pal) => pal.style.removeProperty("--look"));
}

/** A tap squishes the card. The friends hop in a wave from the finger outwards, and the faces blink */
function boop(card: HTMLElement, x: number) {
  navigator.vibrate?.(6);
  if (calm()) return;
  card.querySelector(".code-pad")?.animate([{ scale: "0.975 0.96" }, { scale: 1 }], { duration: 620, easing: JELLY });
  // Shut eyes only make the corners darker, so a blink never spoils a scan
  card.querySelector("[data-eyes]")?.animate({ opacity: [1, 0, 0, 1], offset: [0, 0.2, 0.75, 1] }, { duration: 230 });
  const hands = card.querySelectorAll(".pal-hands span");
  card.querySelectorAll(".pal").forEach((pal, i) => {
    // One still in the air finishes its hop, so quick taps never make it jump
    if (pal.getAnimations().some((a) => a.id === "hop")) return;
    const box = pal.getBoundingClientRect();
    const timing = { id: "hop", duration: 640, delay: Math.min(150, Math.abs(box.x + box.width / 2 - x) * 0.9) };
    pal.animate(HOP, timing);
    hands[i]?.animate(HANDS, timing);
    pal.querySelector(".pal-eyes")?.animate(SQUINT, timing);
    pal.querySelector(":scope > .pal-wear")?.animate(TRAIL, { ...timing, easing: "ease-in-out" });
  });
}

/** A card the friends hold on to, which answers a touch */
function PalCard({ className = "", style, fresh, pals, children }: {
  className?: string;
  style?: CSSProperties;
  fresh?: boolean;
  pals: Parameters<typeof PassPals>[0];
  children: ReactNode;
}) {
  return (
    <div
      className={`code-card ${className}`}
      data-fresh={fresh ? "" : undefined}
      style={style}
      onPointerDown={(e) => watch(e.currentTarget, e.clientX, e.clientY)}
      onPointerMove={(e) => e.buttons && watch(e.currentTarget, e.clientX, e.clientY)}
      onPointerUp={(e) => lookAway(e.currentTarget)}
      onPointerCancel={(e) => lookAway(e.currentTarget)}
      onPointerLeave={(e) => lookAway(e.currentTarget)}
      onClick={(e) => boop(e.currentTarget, e.clientX)}
    >
      <PassPals {...pals} />
      {children}
    </div>
  );
}

/** The code on an open pass, as large as fits. The friends are up while it's the one in front */
export function CodeCard({ code, front, fresh, season, climb }: {
  code: Code;
  front: boolean;
  fresh?: boolean;
  season: Season;
  climb: boolean;
}) {
  const shape = { "--ratio": (code.width + 8) / (code.height + 8) } as CSSProperties;
  return (
    <PalCard style={shape} fresh={fresh} pals={{ up: front, season, climb }}>
      <PassCode code={code} />
    </PalCard>
  );
}

/** Where a code will go: its corners are asleep until there's one */
export function SleepingCard({ season }: { season: Season }) {
  const { size, corners, lids, body } = SLEEPING_CODE;
  return (
    <PalCard className="sleeping" pals={{ up: true, season, climb: true }}>
      <span className="code-pad" aria-hidden="true">
        <svg viewBox={`-3 -3 ${size + 6} ${size + 6}`}>
          <path className="asleep" fillRule="evenodd" d={corners} />
          <path data-eyes fill="#fff" d={lids} />
          <path className="asleep faint" d={body} />
        </svg>
      </span>
    </PalCard>
  );
}

/** Said under a wide barcode whose bars are thin on an upright phone */
export function CodeHint({ code }: { code: Code }) {
  return isPdf417Thin(code) ? <p className="code-hint">Turn your phone sideways</p> : null;
}
