import { calm } from "@/lib/motion";

export interface Point {
  x: number;
  y: number;
}
interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Comes back near where it began, and has an inside. A curved swipe doesn't */
export function isLoop(path: Point[]): boolean {
  if (path.length < 6) return false;
  let length = 0;
  for (let i = 1; i < path.length; i++) length += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  const last = path[path.length - 1];
  const gap = Math.hypot(last.x - path[0].x, last.y - path[0].y);
  const area = Math.abs(path.reduce((sum, p, i) => {
    const q = path[(i + 1) % path.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0)) / 2;
  return length > 120 && gap < length * 0.3 && area > 1500;
}

function inside(path: Point[], x: number, y: number): boolean {
  let within = false;
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const [a, b] = [path[i], path[j]];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) within = !within;
  }
  return within;
}

/** Whether the loop goes around a stop. Around its picture is enough, but not over its edge */
export function holds(path: Point[], box: Box): boolean {
  const y = box.top + box.height / 2;
  let held = 0;
  for (let i = 0; i < 24; i++) if (inside(path, box.left + ((i + 0.5) / 24) * box.width, y)) held++;
  return held >= 3;
}

const stopsIn = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>("[data-stop]")];
export function clearCircled() {
  document.querySelectorAll("[data-circled]").forEach((el) => el.removeAttribute("data-circled"));
}

/** Draws the finger's line, and marks the stops inside it as it goes */
export function startCircle(root: HTMLElement, path: Point[]) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "circle-line");
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
  svg.append(line);
  document.body.append(svg);
  // Changes from companions wait, and the title stays where it is
  document.documentElement.dataset.dragging = "circle";
  clearCircled();

  const draw = () => {
    line.setAttribute("d", "M" + path.map((p) => `${p.x} ${p.y}`).join("L"));
    const loop = isLoop(path);
    for (const el of stopsIn(root)) el.toggleAttribute("data-circled", loop && holds(path, el.getBoundingClientRect()));
  };
  draw();
  return {
    add(point: Point) {
      const last = path[path.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) < 4) return;
      path.push(point);
      draw();
    },
    /** The ids of the stops inside, or none if it was given up */
    end(keep: boolean): string[] {
      delete document.documentElement.dataset.dragging;
      if (!calm()) svg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: "ease-out", fill: "forwards" });
      setTimeout(() => svg.remove(), calm() ? 0 : 260);
      if (!keep) clearCircled();
      return stopsIn(root).filter((el) => el.hasAttribute("data-circled")).map((el) => el.dataset.stop!);
    },
  };
}
