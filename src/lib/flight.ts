import { calm } from "./motion";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Copy {
  /** The photo or drawing itself, filling whatever box it's put in */
  art: Element;
  /** Where all of it would be, with nothing cropped */
  whole: Box;
  /** The part that shows */
  view: Box;
  /** Drawings and logos are shown whole, photos fill their card */
  contain: boolean;
  /** How much of the free width and height is on the left and top, from object-position */
  at: [number, number];
  /** How much of its box a contained picture takes */
  share: number;
  radius: number;
  fill: string;
}

const boxOf = (el: Element): Box => {
  const { x, y, width: w, height: h } = el.getBoundingClientRect();
  return { x, y, w, h };
};
const overlap = (a: Box, b: Box): Box => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
};
const around = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
/** The same as object-fit */
function fit(box: Box, ratio: number, contain: boolean, [px, py]: [number, number], share = 1): Box {
  const w = (contain === box.w / box.h > ratio ? box.h * ratio : box.w) * share;
  const h = w / ratio;
  return { x: box.x + (box.w - w) * px, y: box.y + (box.h - h) * py, w, h };
}
const place = (el: HTMLElement | SVGElement, { x, y, w, h }: Box) =>
  Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });

const loaded = (img: HTMLImageElement) =>
  img.complete && img.naturalWidth > 0 && img.dataset.loading === undefined;

function copyOf(picture: HTMLElement): Copy | null {
  // A photo can lie over its drawing. The photo counts once it shows
  const home = picture.closest(".placeholder-photo") ?? picture;
  const all = [home, ...home.querySelectorAll("img, svg")];
  const photo = all.find((el): el is HTMLImageElement => el instanceof HTMLImageElement && loaded(el));
  const source = photo ?? all.find((el): el is SVGSVGElement => el instanceof SVGSVGElement);
  if (!source) return null;
  const box = boxOf(source);
  if (!box.w || !box.h) return null;

  const style = getComputedStyle(source);
  // A logo has room around it that belongs to the picture
  const padded = !!photo && style.objectFit === "contain";
  let view = padded ? boxOf(photo.parentElement ?? photo) : box;
  let radius = 0;
  let fill = "";
  for (let el: Element | null = source, up = 0; el && up < 6; el = el.parentElement, up++) {
    const look = getComputedStyle(el);
    if (/auto|scroll/.test(look.overflowX)) break;
    if ((el === source && !padded) || /hidden|clip/.test(look.overflowX)) {
      const clip = boxOf(el);
      view = overlap(view, clip);
      const corner = parseFloat(look.borderTopLeftRadius);
      if (corner) radius = (corner * clip.w) / ((el as HTMLElement).offsetWidth || clip.w);
    }
    if (!fill && !/^(transparent|rgba\(.*, 0\))$/.test(look.backgroundColor)) fill = look.backgroundColor;
  }
  if (view.w < 1 || view.h < 1) return null;

  if (!photo) {
    const art = source.cloneNode(true) as SVGSVGElement;
    art.removeAttribute("class");
    art.style.cssText = "position:absolute;display:block;overflow:visible";
    const whole = fit(box, 1, true, [0.5, 0.5]);
    return { art, whole, view, contain: true, at: [0.5, 0.5], share: 1, radius, fill };
  }

  // A canvas has its pixels at once. A second img may not, and would blink
  const art = document.createElement("canvas");
  const ratio = photo.naturalWidth / photo.naturalHeight;
  art.width = Math.min(photo.naturalWidth, 1200);
  art.height = Math.round(art.width / ratio);
  art.getContext("2d")?.drawImage(photo, 0, 0, art.width, art.height);
  art.style.cssText = "position:absolute;display:block";
  const at = style.objectPosition.split(" ").map((v) => (v.endsWith("%") ? parseFloat(v) / 100 : 0.5));
  const whole = fit(box, ratio, padded, [at[0], at[1]]);
  const share = padded ? whole.w / fit(view, ratio, true, [0.5, 0.5]).w : 1;
  return { art, whole, view, contain: padded, at: [at[0], at[1]], share, radius, fill };
}

const FLY = 520;
/** It touches the icon here, as the icon dips under it (see Navigation in Shell.tsx) */
const LANDS = 0.8;

/** A copy of the picture lifts off its card and drops into the Saved tab */
export function flyToSaved(picture: HTMLElement) {
  if (calm()) return;
  const tab = document.querySelector("[data-tab='saved']");
  const icon = tab?.querySelector("svg");
  if (!tab || !icon) return;
  const to = boxOf(icon);
  const end = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  // Off screen, or under an open sheet
  if (!tab.contains(document.elementFromPoint(end.x, end.y))) return;
  const copy = copyOf(picture);
  if (!copy) return;

  const { view, whole, radius } = copy;
  const flyer = document.createElement("div");
  flyer.setAttribute("aria-hidden", "true");
  flyer.style.cssText = "position:fixed;z-index:90;pointer-events:none;will-change:transform,opacity";
  place(flyer, view);
  const shadow = document.createElement("i");
  shadow.style.cssText = `position:absolute;inset:0;border-radius:${radius}px;box-shadow:0 0 0 3px #fff,0 14px 34px #08142159`;
  const frame = document.createElement("div");
  frame.style.cssText = `position:absolute;inset:0;overflow:hidden;border-radius:${radius}px;background:${copy.fill}`;
  place(copy.art as SVGElement, { ...whole, x: whole.x - view.x, y: whole.y - view.y });
  frame.append(copy.art);
  flyer.append(shadow, frame);
  document.body.append(flyer);

  const dx = end.x - (view.x + view.w / 2);
  const dy = end.y - (view.y + view.h / 2);
  const small = 24 / Math.max(view.w, view.h);
  const lift = Math.min(44, 16 + Math.abs(dy) * 0.07);
  const steps = 24;
  const path: Keyframe[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Sideways evenly, down like something let go of
    const x = dx * t * t * (3 - 2 * t);
    const y = dy * t ** 2.1 - lift * Math.sin(Math.PI * t);
    const size = small ** (t ** 1.2);
    path.push({ offset: t * LANDS, transform: `translate(${x}px, ${y}px) scale(${size})`, opacity: 1 });
  }
  path.push({ offset: 1, transform: `translate(${dx}px, ${dy + 3}px) scale(${small * 0.35})`, opacity: 0 });
  flyer.animate(path, { duration: FLY, fill: "forwards" });
  shadow.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "ease-out" });
  // A timer, because animations stand still while the page is in the background
  setTimeout(() => flyer.remove(), FLY);
}

const KEEP = 800;
const GROW = 360;
/** --glide in base.css, so the picture and the sheet move as one */
const glide = "cubic-bezier(0.32, 0.72, 0, 1)";
/** How long the copy stands in for a photo that is still loading */
const PATIENCE = 4000;
let remembered: { copy: Copy; until: number } | null = null;
let growing: { cover: HTMLElement; stop: () => void } | null = null;

/** Call when a card is tapped, before the sheet opens */
export function rememberPicture(picture: HTMLElement) {
  const copy = calm() ? null : copyOf(picture);
  remembered = copy && { copy, until: performance.now() + KEEP };
  const mine = remembered;
  setTimeout(() => {
    if (remembered === mine) remembered = null;
  }, KEEP);
}

/** Call once the place sheet is open: the tapped picture grows into the sheet's own */
export function growInto(dialog: HTMLDialogElement, cover: HTMLElement) {
  // An effect may run twice in development. The second call leaves the first alone
  if (!dialog.open || (!remembered && growing?.cover === cover)) return;
  growing?.stop();
  const from = remembered;
  remembered = null;
  if (!from || performance.now() > from.until || calm() || matchMedia("(min-width: 640px)").matches) return;
  const panel = cover.closest<HTMLElement>(".popup");
  if (!panel) return;

  // The panel is still on its way up, but the dialog around it is already in place
  const bottom = dialog.getBoundingClientRect().bottom;
  const sheet = boxOf(panel);
  const now = boxOf(cover);
  if (!now.w || !now.h) return;
  const inPanel = { ...now, x: now.x - sheet.x, y: now.y - sheet.y };
  const final = { ...now, y: bottom - sheet.h + inPanel.y };
  const { copy } = from;
  const whole = fit(final, copy.whole.w / copy.whole.h, copy.contain, copy.at, copy.share);
  const scale = copy.whole.w / whole.w;
  // The card's view, measured at the picture's final size
  const start = {
    x: whole.x + (copy.view.x - copy.whole.x) / scale,
    y: whole.y + (copy.view.y - copy.whole.y) / scale,
    w: copy.view.w / scale,
    h: copy.view.h / scale,
  };
  const area = around(start, final);
  const crop = (b: Box, corners: string) =>
    `inset(${b.y - area.y}px ${area.x + area.w - b.x - b.w}px ${area.y + area.h - b.y - b.h}px ${b.x - area.x}px round ${corners})`;
  const top = inPanel.y < 1 ? parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 0 : 0;
  const r = copy.radius / scale;

  const frame = document.createElement("div");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = `position:fixed;z-index:1;pointer-events:none;background:${copy.fill};will-change:transform,clip-path`;
  frame.style.transformOrigin = `${whole.x - area.x}px ${whole.y - area.y}px`;
  frame.style.clipPath = crop(final, `${top}px ${top}px 0px 0px`);
  place(frame, area);
  place(copy.art as SVGElement, { ...whole, x: whole.x - area.x, y: whole.y - area.y });
  frame.append(copy.art);
  dialog.append(frame);
  cover.style.opacity = "0";
  // The buttons would show below the picture. They come in once it lies under them
  const buttons = panel.querySelector<HTMLElement>(".sheet-cover.on-photo");
  if (buttons) buttons.style.opacity = "0";
  const showButtons = () => {
    if (!buttons?.style.opacity) return;
    buttons.style.opacity = "";
    buttons.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
  };
  frame.animate(
    [
      {
        transform: `translate(${copy.whole.x - whole.x}px, ${copy.whole.y - whole.y}px) scale(${scale})`,
        clipPath: crop(start, `${r}px ${r}px ${r}px ${r}px`),
      },
      { transform: "none", clipPath: frame.style.clipPath },
    ],
    { duration: GROW, easing: glide }
  );

  let done = false;
  let timer = 0;
  const finish = (fade: number) => {
    if (done) return;
    done = true;
    growing = null;
    clearTimeout(timer);
    closing.disconnect();
    for (const type of ["pointerdown", "touchstart", "wheel", "scroll"]) dialog.removeEventListener(type, touched, true);
    // Its own entrance has been missed, so it takes over finished
    for (const a of cover.getAnimations({ subtree: true })) {
      if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish();
    }
    cover.style.opacity = "";
    showButtons();
    frame.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fade, easing: "ease-out", fill: "forwards" });
    setTimeout(() => frame.remove(), fade);
  };
  growing = { cover, stop: () => finish(0) };

  let landed = false;
  // Once it's part of the panel it can be dragged along, but not scrolled
  const touched = (e: Event) => {
    if (!landed || e.type === "scroll") finish(90);
  };
  for (const type of ["pointerdown", "touchstart", "wheel", "scroll"])
    dialog.addEventListener(type, touched, { capture: true, passive: true });
  const closing = new MutationObserver(() => {
    if ((!dialog.open || dialog.dataset.closing !== undefined) && !landed) finish(90);
  });
  closing.observe(dialog, { attributeFilter: ["open", "data-closing"] });

  const began = performance.now();
  const showing = () => {
    const photo = cover.querySelector("img");
    return photo ? loaded(photo) || (copy.contain && !!cover.querySelector(".place-icon")) : !!cover.querySelector("svg");
  };
  const wait = () => {
    const age = performance.now() - began;
    if (!landed && (Math.abs(panel.getBoundingClientRect().bottom - bottom) < 0.5 || age > 900)) {
      landed = true;
      // From here it lies in the panel, under the sheet's buttons
      const at = boxOf(cover);
      const base = boxOf(panel);
      frame.style.position = "absolute";
      frame.style.left = `${at.x - base.x + area.x - final.x}px`;
      frame.style.top = `${at.y - base.y + area.y - final.y}px`;
      panel.append(frame);
      showButtons();
    }
    if (landed && (showing() || age > PATIENCE)) {
      const photo = cover.querySelector("img");
      if (photo && loaded(photo)) void photo.decode().catch(() => {}).then(() => finish(160));
      else finish(160);
      return;
    }
    timer = window.setTimeout(wait, 16);
  };
  timer = window.setTimeout(wait, GROW);
}
