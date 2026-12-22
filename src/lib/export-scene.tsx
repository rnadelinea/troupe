import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { DayScene } from "@/components/plan/DayScene";
import type { SceneTheme } from "@/lib/theme";

/** Daylight inks, as in styles/scene.css. An export is always light. */
export const SCENE_INKS: Record<SceneTheme, Record<string, string>> = {
  japan: { sky: "#dfe6ea", far: "#a9bfcf", mid: "#7fa0b8", near: "#5f86a3", detail: "#b8482f", sun: "#dd6a4f", cap: "#fff", print: "#17304a" },
  vietnam: { sky: "#f3e6c8", far: "#bfcfae", mid: "#8fb097", near: "#5f9184", detail: "#8c3b22", sun: "#dd8f3c", cap: "#fff", print: "#1c3b34" },
  korea: { sky: "#ece7da", far: "#a9c4b8", mid: "#7ba79c", near: "#47759a", detail: "#234c46", sun: "#cf4a36", cap: "#fffdf5", print: "#1d3143" },
};

const RULES = `.line-sky,.line-far,.line-near,path.line-mid{fill:none}
.mist{stroke-width:5;stroke-linecap:round}.drum{stroke-width:1.2}
.drum-teeth{stroke-width:4;stroke-dasharray:1.4 2.3}
.ridges,.water{stroke-width:1.3;stroke-linecap:round}.ribs{stroke-width:1.4}.swell{stroke-width:1.2}`;

export function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** The day's printed scene as a picture, 360 by 150. `share` moves the sun along the trip. */
export async function sceneImage(theme: SceneTheme, share = 0.5): Promise<HTMLImageElement | null> {
  const host = document.createElement("div");
  const root = createRoot(host);
  flushSync(() => root.render(<DayScene theme={theme} />));
  const svg = host.querySelector("svg")!;
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.setAttribute("width", "1440");
  svg.setAttribute("height", "600");
  const off = share - 0.5;
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent =
    RULES +
    Object.entries(SCENE_INKS[theme])
      .map(([ink, color]) => `.ink-${ink}{fill:${color}}.line-${ink}{stroke:${color}}.stop-${ink}{stop-color:${color}}`)
      .join("") +
    (theme === "korea"
      ? ""
      : `.depth-sky{transform:translate(${off * 130 - 16}px,${off * off * 90 - 12}px)}`);
  svg.prepend(style);
  const image = await loadImage(
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML)}`
  );
  root.unmount();
  return image;
}
