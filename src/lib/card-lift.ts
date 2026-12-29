import { calm } from "@/lib/motion";

let tapped: { box: DOMRect; until: number } | null = null;

/** Call when a card is tapped, before its pass opens */
export function rememberCard(card: Element) {
  tapped = { box: card.getBoundingClientRect(), until: performance.now() + 700 };
}

/** The tapped card grows into the open pass, instead of a sheet coming up */
export function liftInto(panel: HTMLElement) {
  const from = tapped;
  tapped = null;
  if (!from || performance.now() > from.until || calm() || matchMedia("(min-width: 640px)").matches) return;
  const height = panel.offsetHeight;
  const top = Math.max(0, from.box.top - (innerHeight - height));
  const bottom = Math.max(0, innerHeight - from.box.bottom);
  const right = Math.max(0, innerWidth - from.box.right);
  panel.animate(
    [
      { transform: "none", clipPath: `inset(${top}px ${right}px ${bottom}px ${Math.max(0, from.box.left)}px round 16px)` },
      { transform: "none", clipPath: "inset(0 0 0 0 round 16px 16px 0 0)" },
    ],
    { duration: 420, easing: "cubic-bezier(0.32, 0.72, 0, 1)" }
  );
}
