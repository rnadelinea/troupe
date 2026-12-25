import type { FlightPart, PlaceCategory } from "@/types/trip";

/*
 * An emblem for each well-known place, on a 48 grid.
 * One bold symbol, two or three colors, no scenery: closer to a family crest than a picture.
 * Our own drawings, never a venue's logo.
 */
const INK = {
  navy: "#2b3660",
  plum: "#57417f",
  blue: "#3a7abf",
  sky: "#a6d5e7",
  teal: "#2a7681",
  green: "#3b7c59",
  leaf: "#8fc171",
  gold: "#f7bb45",
  sand: "#f0d7a8",
  cream: "#fff5e2",
  orange: "#e67d49",
  red: "#d8452f",
  pink: "#f7c4c0",
  rose: "#d7597b",
  brown: "#7c4a32",
  grey: "#929cab",
  stone: "#e2dac8",
  butter: "#f9dc92",
  blush: "#f8d3cb",
  caramel: "#d98a5b",
  wine: "#8f2820",
  mist: "#bcc6d3",
} as const;
/** The side of each color that faces away from the light */
const SHADE: Record<keyof typeof INK, string> = {
  navy: "#20294b",
  plum: "#443168",
  blue: "#2f67a4",
  sky: "#8bc0d6",
  teal: "#1f616b",
  green: "#2d6446",
  leaf: "#78aa5b",
  gold: "#e29f33",
  sand: "#dcbf8a",
  cream: "#efdcbc",
  orange: "#ce6637",
  red: "#b63626",
  pink: "#e8a7a5",
  rose: "#bb4567",
  brown: "#643926",
  grey: "#798494",
  stone: "#bdb3a0",
  butter: "#e0b55e",
  blush: "#dd9b94",
  caramel: "#b96c41",
  wine: "#7a211a",
  mist: "#9eabbc",
};
type Base = keyof typeof INK;
/** A color, or with a 2 its shaded side */
type Ink = Base | `${Base}2`;
/** A line or mark drawn in a shaded color, where the fold shades it again */
const deeper = (hex: string) =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.84).toString(16).padStart(2, "0")).join("")}`;
const color = (ink: Ink) => (ink.endsWith("2") ? SHADE[ink.slice(0, -1) as Base] : INK[ink as Base]);
/** A filled shape, or a line when it has a width */
export type Shape = [Ink, string, number?];
/** What a shape does, once, when its place is opened */
export type Move = "bloom" | "flicker" | "drift" | "steam" | "sway" | "swing" | "rock" | "slide" | "draw" | "settle";
export interface PlaceArt {
  sky: string;
  shapes: Array<{ ink: string; /** Its right half, when it is folded down the middle */ shade?: string; d: string; line?: number; move: Move }>;
}

const MOVES = new Map<string, Move>();
/** A shape that always moves the same way: waves drift, flames flicker */
export const moves = (move: Move, d: string) => {
  MOVES.set(d, move);
  return d;
};

// Shapes
export const O = (x: number, y: number, r: number, ry = r) =>
  `M${x - r} ${y}a${r} ${ry} 0 1 1 ${2 * r} 0a${r} ${ry} 0 1 1 ${-2 * r} 0z`;
export const B = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;
export const R = (x: number, y: number, w: number, h: number, r = 1.4) =>
  `M${n2(x + r)} ${y}h${n2(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${n2(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}h${n2(2 * r - w)}a${r} ${r} 0 0 1 ${-r} ${-r}v${n2(2 * r - h)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
/** The shaded edge of a ball or a dish, away from the light */
export const crescent = (x: number, y: number, r: number) => {
  const k = n2(r * 0.7071);
  return `M${n2(x + k)} ${n2(y - k)}a${r} ${r} 0 0 1 ${n2(-2 * k)} ${n2(2 * k)} ${n2(r * 1.17)} ${n2(r * 1.17)} 0 0 0 ${n2(2 * k)} ${n2(-2 * k)}z`;
};
export const many = (f: (x: number) => string, ...xs: number[]) => xs.map(f).join("");
const n2 = (n: number) => Number(n.toFixed(2));
export const n1 = (n: number) => Number(n.toFixed(1));
/** One petal pointing `turn` degrees clockwise from up; sharp ones make leaves and flames */
export const petal = (turn: number, r: number, w: number, x = 24, y = 24, sharp = false, from = 0) => {
  const a = ((turn - 90) * Math.PI) / 180;
  const at = (along: number, side: number) =>
    `${n1(x + Math.cos(a) * along - Math.sin(a) * side)} ${n1(y + Math.sin(a) * along + Math.cos(a) * side)}`;
  const mid = from + (r - from) * 0.45;
  return sharp
    ? `M${at(from, 0)}Q${at(mid, -w * 1.6)} ${at(r, 0)}Q${at(mid, w * 1.6)} ${at(from, 0)}z`
    : `M${at(from, 0)}C${at(mid, -w * 1.2)} ${at(r, -w * 1.3)} ${at(r, 0)}C${at(r, w * 1.3)} ${at(mid, w * 1.2)} ${at(from, 0)}z`;
};
export const flower = (n: number, r: number, w: number, x = 24, y = 24, sharp = false, from = 0, turn = 0) =>
  moves("bloom", Array.from({ length: n }, (_, i) => petal(turn + (i * 360) / n, r, w, x, y, sharp, from)).join(""));
/** Points in and out around a circle: a star, spines or cog teeth */
export const star = (n: number, out: number, inn: number, x = 24, y = 24, wide = 0) =>
  moves("bloom", "M" + Array.from({ length: n }, (_, i) => {
    const at = (part: number, r: number) => {
      const a = ((i + part) / n) * 2 * Math.PI - Math.PI / 2;
      return `${n1(x + Math.cos(a) * r)} ${n1(y + Math.sin(a) * r)}`;
    };
    return wide ? [at(-wide, out), at(wide, out), at(wide + 0.08, inn), at(0.92 - wide, inn)].join("L") : [at(0, out), at(0.5, inn)].join("L");
  }).join("L") + "z");
/** A roof with upturned eaves; y is where the eaves sit */
export const roof = (x: number, y: number, half: number, h: number, ridge = half * 0.4) =>
  `M${n1(x - half)} ${y}Q${n1(x - half * 0.7)} ${n1(y - h * 0.2)} ${n1(x - ridge)} ${n1(y - h)}H${n1(x + ridge)}Q${n1(x + half * 0.7)} ${n1(y - h * 0.2)} ${n1(x + half)} ${y}z`;
/** A plump roof over the middle, its soft tips turned up; y is its underside */
export const eave = (y: number, half: number, h: number, top: number) =>
  `M${n1(24 - half)} ${n1(y - 2.6)}Q${n1(24 - half * 0.72)} ${n1(y - 1.4)} ${n1(24 - top)} ${n1(y - h)}H${n1(24 + top)}Q${n1(24 + half * 0.72)} ${n1(y - 1.4)} ${n1(24 + half)} ${n1(y - 2.6)}Q${n1(23 + half)} ${y} ${n1(20 + half)} ${y}H${n1(28 - half)}Q${n1(25 - half)} ${y} ${n1(24 - half)} ${n1(y - 2.6)}z`;
/** Storeys under stacked roofs, narrower toward the spire */
export const pagoda = (x: number, base: number, n: number, half: number, step: number, top: Ink, body: Ink): Shape[] => {
  const tiers = Array.from({ length: n }, (_, i) => ({ y: base - step * (i + 0.45), w: half * (1 - (i * 0.5) / n) }));
  const storeys = tiers.map(({ y, w }) => B(n1(x - w * 0.55), n1(y), n1(w * 1.1), n1(step * 0.45))).join("");
  const roofs = tiers.map(({ y, w }) => roof(x, n1(y), w, step * 0.55, w * 0.55)).join("");
  const tip = n1(base - n * step - 4);
  return [[body, storeys], [top, roofs + B(x - 0.5, tip, 1, 6) + O(x, tip, 1.1) + O(x, n1(tip + 2.6), 1.6, 0.7)]];
};
export const torii = (x: number, y: number, s: number) =>
  `M${x - 19 * s} ${y}q${19 * s} ${5 * s} ${38 * s} 0l${-1.6 * s} ${5.6 * s}q${-17.4 * s} ${3.4 * s} ${-34.8 * s} 0z` +
  B(x - 15 * s, y + 10.5 * s, 30 * s, 3.4 * s) + B(x - 1.7 * s, y + 5 * s, 3.4 * s, 6 * s) +
  `M${n1(x - 11 * s)} ${n1(y + 5 * s)}h${n1(4 * s)}l${n1(-0.5 * s)} ${n1(26 * s)}h${n1(-4.4 * s)}z` +
  `M${n1(x + 7 * s)} ${n1(y + 5 * s)}h${n1(4 * s)}l${n1(0.9 * s)} ${n1(26 * s)}h${n1(-4.4 * s)}z`;
/** The dark cap along a torii's top beam, and the footings its posts stand in */
export const ridge = (x: number, y: number, s: number) => `M${n1(x - 18.4 * s)} ${n1(y + 0.4)}q${n1(18.4 * s)} ${n1(5 * s)} ${n1(36.8 * s)} 0`;
export const feet = (x: number, y: number, s: number) => many((side) => B(n1(x + side * 9.4 * s - 3 * s), n1(y + 28 * s), n1(6 * s), n1(3.6 * s)), -1, 1);
/** Little lights strung along an arch */
export const bulbs = (r: number, y: number, base: number) =>
  many((a) => O(n1(24 - Math.cos((a * Math.PI) / 180) * r), n1(y - Math.sin((a * Math.PI) / 180) * r), 0.8), 0, 30, 60, 90, 120, 150, 180) +
  many((v) => O(24 - r, v, 0.8) + O(24 + r, v, 0.8), n1(y + (base - y) / 3), n1(y + ((base - y) * 2) / 3));
/** A snow crystal: six arms, each with two pairs of branches */
export const flake = (r: number) => {
  const at = (deg: number, len: number, x = 24, y = 24) => [x + Math.sin((deg * Math.PI) / 180) * len, y - Math.cos((deg * Math.PI) / 180) * len];
  return many((a) => {
    const branch = (from: number, len: number) => {
      const [x, y] = at(a, from);
      return many((t) => `M${n1(x)} ${n1(y)}L${at(a + t, len, x, y).map(n1).join(" ")}`, -50, 50);
    };
    return `M24 24L${at(a, r).map(n1).join(" ")}` + branch(r * 0.42, r * 0.26) + branch(r * 0.68, r * 0.3);
  }, 0, 60, 120, 180, 240, 300);
};
export const wave = (y: number) => moves("drift", `M5 ${y}q4.75-5 9.5 0t9.5 0 9.5 0 9.5 0`);
export const arch = (r: number, base = 40, y = 24) => `M${24 - r} ${base}V${y}a${r} ${r} 0 0 1 ${2 * r} 0V${base}`;
export const peak = (x: number, y: number, half: number, base = 39) => `M${x} ${y}L${x + half} ${base}H${x - half}z`;
/** A rounded limestone hill */
export const hump = (x: number, y: number, half: number, base = 41) =>
  `M${x - half} ${base}Q${n1(x - half * 0.75)} ${y} ${x} ${y}Q${n1(x + half * 0.75)} ${y} ${x + half} ${base}z`;
export const drop = (x: number, y: number, s: number) =>
  moves("flicker", `M${x} ${y}q${12 * s} ${11 * s} ${12 * s} ${21 * s}a${12 * s} ${12 * s} 0 0 1 ${-24 * s} 0q0-${10 * s} ${12 * s}-${21 * s}z`);

export const FLAME = moves("flicker", "M25 6q11 10 11 21a12 12 0 0 1-24 0q0-7 5-11 1 5 4 6 0-9 4-16z");
export const BOWL = "M7 26h34q0 9-9 13v2H16v-2q-9-4-9-13z";
export const HULL = moves("rock", "M5 28h38q-3 11-11 11H16Q8 39 5 28z");
export const STEAM = moves("steam", "M18 15q-3.5-3.5 0-7M30 15q-3.5-3.5 0-7");
export const TREE = moves("sway", "M24 40Q25 28 22 17");
export const FRONDS = moves("sway", many((a) => petal(a, 17, 3.2, 22, 17, true), -105, -62, -15, 35, 72, 112));

// Emblems used by more than one place
export const bowl = (ink: Base, ...above: Shape[]): Shape[] => [
  ...above,
  [ink, BOWL],
  [`${ink}2`, "M9.3 33.8Q24 38 38.7 33.8 36.5 37 32 39v2H16v-2q-4.5-2-6.7-5.2z"],
];
export const castle = (wall: Ink, top: Base, base: Base): Shape[] => [
  [wall, B(15.5, 25, 17, 9) + B(18.5, 14, 11, 7)],
  [base, "M10.5 42l3.7-9h19.6l3.7 9z"],
  [`${base}2`, "M15 36.4h5M24 36.4h6M18 39.4h6M28 39.4h5", 1],
  [top, eave(26.6, 16.8, 8, 8) + eave(15.6, 12.6, 8.6, 5)],
  ["gold", O(19.6, 6.4, 1.5) + O(28.4, 6.4, 1.5)],
  [wall, "M24 18.6l6 7H18z"],
  ["navy", many((x) => R(x, 28, 2.6, 3.4, 0.6), 17.6, 22.7, 27.8) + many((x) => R(x, 16.6, 2.2, 2.6, 0.5), 20.4, 25.4)],
];
export const lantern = (x: number, y: number, r: number, ink: Base, trim: Ink): Shape[] => [
  [trim, `M${x} ${n1(y - r * 1.45)}V${n1(y + r * 1.6)}`, 1.2],
  [trim, B(n1(x - r * 0.45), n1(y - r * 1.08), n1(r * 0.9), n1(r * 2.16))],
  [ink, O(x, y, r, r * 0.88)],
  [`${ink}2`, O(x, y, n1(r * 0.62), n1(r * 0.88)) + O(x, y, n1(r * 0.22), n1(r * 0.88)), n1(r * 0.075)],
];
export const cup = (ink: Base, top: Base, art?: Ink): Shape[] => [
  ["cream", moves("steam", "M23 14q-3-2.5 0-4.8t0-4.7"), 2.4],
  [`${ink}2`, O(23, 40.4, 17, 2.6)],
  [ink, O(23, 39.6, 17, 2.6)],
  [`${ink}2`, "M36 24q7-.8 6.6 4t-8.6 5.2", 3.2],
  [ink, "M8.5 21h29v7q0 11.5-10 11.5h-9q-10 0-10-11.5z"],
  [`${ink}2`, "M37.5 21v7q0 11.5-10 11.5H25q8-2 8-11.5v-7z"],
  [ink, O(23, 21, 14.5, 4.8)],
  [top, O(23, 21.2, 12.2, 3.6)],
  ...(art ? ([[art, "M23 23.7Q17.6 21.5 19.4 19.9 21.6 18.7 23 20.3 24.4 18.7 26.6 19.9 28.4 21.5 23 23.7z"]] as Shape[]) : []),
];
export const cabin = (ink: Base, glass: Ink, line: Ink): Shape[] => [
  [line, "M4 14L44 8", 2],
  [line, "M24 11v8", 2.6],
  [line, O(24, 11, 2.4)],
  [ink, "M14 18h20q4 0 4 4v13q0 5-5 5H15q-5 0-5-5V22q0-4 4-4z"],
  [`${ink}2`, "M10 33.5h28V35q0 5-5 5H15q-5 0-5-5z"],
  [glass, B(13, 22, 6.2, 8.5) + B(20.9, 22, 6.2, 8.5) + B(28.8, 22, 6.2, 8.5)],
];
export const globe = (band: Base): Shape[] => [
  [`${band}2`, "M6.7 34A20 6 -30 0 1 41.3 14", 3],
  ["cream", O(24, 24, 13)],
  ["cream2", crescent(24, 24, 13)],
  ["sky", "M14 19q5-7 11-6-1 4-5 4-1 4-6 2zM26 28q5-2 8 0-2 5-6 7-3-2-2-7z"],
  [band, "M6.7 34A20 6 -30 0 0 41.3 14", 3.2],
];
/** One of the Golden Bridge's stone hands, palm up; `way` is the side its thumb is on */
export const hand = (x: number, way: 1 | -1): Shape[] => {
  const at = (dx: number, y: number) => `${n1(x + dx * way)} ${y}`;
  return [
    ["stone2", `M${at(3, 35)}Q${at(8.4, 34)} ${at(9.4, 28.6)}`, 4.6],
    ["stone", `M${at(-5.6, 14.5)}L${at(-4.6, 28)}M${at(-0.4, 10.5)}L${at(-0.2, 28)}M${at(4.8, 13.5)}L${at(4, 28)}`, 4.7],
    ["stone", `M${at(-7, 26)}L${at(6.6, 26)}Q${at(7.4, 34)} ${at(4.4, 37.5)}L${at(4.8, 47)}L${at(-4.8, 47)}L${at(-4.4, 37.5)}Q${at(-8, 34)} ${at(-7, 26)}z`],
  ];
};
export const awning = (a: Base, b: Base): Shape[] => [
  [b, "M10 12h28l5 13H5z" + B(9, 25, 2.6, 16) + B(36.4, 25, 2.6, 16)],
  [a, "M10 12h5.6l-3 13H5zM21.2 12h5.6l1 13h-7.6zM32.4 12H38l5 13h-7.6z" + many((x) => `M${x} 25h7.6a3.8 3.8 0 0 1-7.6 0z`, 5, 20.2, 35.4)],
  [b, many((x) => `M${x} 25h7.6a3.8 3.8 0 0 1-7.6 0z`, 12.6, 27.8)],
  ["orange", many((x) => O(x, 32.5, 2.3), 15, 24)],
  ["leaf", many((x) => O(x, 32.5, 2.3), 19.5, 28.5, 33)],
  [b, B(9, 34, 30, 3.4)],
  [`${b}2`, B(9, 36.6, 30, 1)],
];
export const sushi: Shape[] = [
  ["cream", "M9 30q0-5 6-5h18q6 0 6 5v3q0 5-6 5H15q-6 0-6-5z"],
  ["cream2", "M9 33q15 2.5 30 0 0 5-6 5H15q-6 0-6-5z"],
  ["orange", "M5 27q3-14 19-14t19 11q1 7-6 5-13-4-26 1-7 2-6-3z"],
  ["orange2", "M5.3 26q6-3.5 18.7-3.5T43 25.5q0 5-6 3.5-13-4-26 1-6 1.5-5.7-4z"],
  ["cream", "M15.5 17l2.5 6.5M23.5 15l2.5 6.5M31.5 16.5l2.3 6", 1.7],
];
export const crab: Shape[] = [
  ["red2", "M14 27l-7-3M13 32l-7 2M16 36l-5 5M34 27l7-3M35 32l7 2M32 36l5 5", 2.8],
  ["red", "M13 23L10 17M35 23l3-6", 3],
  ["red", O(24, 30, 13, 9) + "M10 14L7 7a6.5 6.5 0 1 0 8 1zM38 14l3-7a6.5 6.5 0 1 1-8 1z"],
  ["red2", "M11.8 33q12.2 3 24.4 0-2.5 6-12.2 6t-12.2-6z"],
  ["cream", O(20, 27.5, 2.2) + O(28, 27.5, 2.2)],
  ["navy", O(20.4, 27.7, 1.1) + O(27.6, 27.7, 1.1)],
];

/** Most emblems are lit from the left, as if folded down the middle. `flat` ones face sideways and carry their own shade.
 * `move` is for a picture that moves as one thing, such as a boat or a train. */
/** The first that matches wins, so narrower names come first */
/** `float` drawings, such as a kite or a crest, never cast a shadow on the ground */
type Light = "flat" | "float" | "float flat";
export type Emblem = readonly [Base, Shape[], Move?, Light?];
/** For places without an emblem of their own: hotels, a friend's cafe, the way to the airport */
const PLAIN: Record<PlaceCategory | FlightPart, Emblem> = {
  stay: ["plum", [["gold", crescent(36, 12, 6)], ["cream", star(4, 2.2, 0.8, 12, 9) + star(4, 1.6, 0.6, 22, 13)], ["cream", R(9.4, 21.6, 11, 9.4, 3.4)], ["blue", "M19 31.5V28q0-4 4-4h12.5q4.5 0 4.5 4.5v3z"], ["cream", B(8, 30, 32, 5.5)], ["brown", R(4.4, 17.5, 4.6, 24, 2) + R(39, 24.5, 4.6, 17, 2) + B(5, 34.5, 38, 4.6)]]],
  food: ["orange", [["cream", O(24, 24, 13.5)], ["cream2", O(24, 24, 9.6), 1], ["green", petal(-50, 8, 2.8, 24, 27, true) + petal(50, 8, 2.8, 24, 27, true) + petal(0, 9, 2.8, 24, 27, true)], ["red", O(20.5, 27, 3.4) + O(27.5, 27, 3.4)], ["navy", "M4 9v7q0 3 2.5 3T9 16V9M6.5 9v30", 1.7], ["navy", "M43 9q-4.5 5-4.5 14H43z"], ["navy", "M42 22v17", 2]], undefined, "flat"],
  sight: ["teal", [["cream", "M8 16h8l3-5h10l3 5h8q3 0 3 3v18q0 3-3 3H8q-3 0-3-3V19q0-3 3-3z"], ["orange", B(5, 21, 38, 4)], ["navy", O(24, 28, 9.8)], ["sky", O(24, 28, 6.6)], ["cream", O(21.6, 25.6, 1.8)], ["red", O(38, 18.6, 1.3)]]],
  activity: ["rose", [["gold", "M6 20.5L35 9l2.3 5.8a3.7 3.7 0 0 0 2.7 6.9L42.5 27.5 13.5 39l-2.3-5.8a3.7 3.7 0 0 0-2.7-6.9z"], ["gold2", "M31.5 14l1 2.5M33.5 19l1 2.5M35.5 24l1 2.5", 1.6], ["cream", star(5, 6, 2.6, 21.5, 24.5)]], "swing", "flat"],
  transit: ["sky", [["navy", "M17 36l-5 6M31 36l5 6M14 40.5h20", 2.4], ["red", R(12, 4.5, 24, 32.5, 6.5)], ["navy", R(15.4, 9, 17.2, 11, 3)], ["cream", B(12, 23, 24, 2.8)], ["gold", O(17.8, 31, 2.3) + O(30.2, 31, 2.3)]], "slide"],
  other: ["leaf", [["cream", "M5 29l12.7-4 12.6 4L43 25v14l-12.7 4-12.6-4L5 43z"], ["cream2", "M17.7 25l12.6 4v14l-12.6-4z"], ["red", "M24 35Q12.5 23 12.5 15.5a11.5 11.5 0 0 1 23 0Q35.5 23 24 35z"], ["cream", O(24, 15.5, 4.2)]]],
  in: ["gold", [["navy", "M18.5 14V7.5h11V14", 2.4], ["navy", O(14, 41, 2.2) + O(34, 41, 2.2)], ["blue", "M11 13h26q3 0 3 3v21q0 3-3 3H11q-3 0-3-3V16q0-3 3-3z"], ["cream", B(14, 13, 3, 27) + B(31, 13, 3, 27)], ["red", O(24, 26.5, 4)], ["cream", star(5, 2.4, 1, 24, 26.5)]], "swing"],
  fly: ["blue", [["sky", "M4 13h8M37 9h7M6 40h6M38 38h5", 1.8], ["cream", "M24 4q3.2 3 3.2 10v5.5L43 29v4.2l-15.8-5v9l5 3.8v3L24 42l-8.2 2v-3l5-3.8v-9L5 33.2V29l15.8-9.5V14Q20.8 7 24 4z"], ["navy", "M22.3 10.5q1.7-1.5 3.4 0", 1.4], ["orange", "M20.8 35.5h6.4v1.7l-3.2 2-3.2-2z"]], "settle"],
  out: ["gold", [["cream", "M17 9l19-3v32H17z"], ["navy", "M12 9h20q3 0 3 3v28q0 3-3 3H12z"], ["navy2", B(12, 9, 3.2, 34)], ["gold", O(25, 23, 6), 1.5], ["gold", O(25, 23, 2.4, 6) + "M19 23h12", 1], ["gold", B(20, 34, 10, 1.8)]], undefined, "flat"],
};

/** One stretch of a path in absolute terms: its command, its numbers, where it ends */
type Step = { c: string; n: number[]; x: number; y: number };
const TAKES: Record<string, number> = { M: 2, L: 2, T: 2, H: 1, V: 1, Q: 4, S: 4, C: 6, A: 7, Z: 0 };
/** A path split into its closed or open parts */
const parts = (d: string): Step[][] => {
  const out: Step[][] = [];
  let x = 0, y = 0, x0 = 0, y0 = 0;
  for (const [, letter, tail] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const nums = (tail.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    let c = letter.toUpperCase();
    const near = letter !== c;
    if (c === "Z") {
      out.at(-1)?.push({ c, n: [], x: x0, y: y0 });
      [x, y] = [x0, y0];
      continue;
    }
    for (let i = 0; i < nums.length; i += TAKES[c === "M" ? "M" : c]) {
      if (c === "M" && i) c = "L";
      let n = nums.slice(i, i + TAKES[c]);
      const [ox, oy] = near ? [x, y] : [0, 0];
      if (c === "H") n = [n[0] + ox, y];
      else if (c === "V") n = [x, n[0] + oy];
      else if (c === "A") n = [...n.slice(0, 5), n[5] + ox, n[6] + oy];
      else n = n.map((v, j) => v + (j % 2 ? oy : ox));
      [x, y] = n.slice(-2);
      if (c === "M") {
        out.push([]);
        [x0, y0] = [x, y];
      }
      // A part drawn on after a close starts where the last one did
      else if (out.at(-1)?.at(-1)?.c === "Z") out.push([{ c: "M", n: [x0, y0], x: x0, y: y0 }]);
      out.at(-1)?.push({ c: c === "H" || c === "V" ? "L" : c, n, x, y });
    }
  }
  return out;
};
const inside = ({ x, y }: Step) => x > 1 && x < 47 && y > 1 && y < 47;
/** Softens the corners where two straight sides meet; a small detail gives up less than a wall */
const soften = (steps: Step[]) => {
  const said = ({ c, n }: Step) => c + n.map(n2).join(" ");
  if (steps.at(-1)?.c !== "Z") return steps.map(said).join("");
  const ring = steps.slice(0, -1);
  const last = ring.at(-1)!;
  if (Math.hypot(last.x - ring[0].x, last.y - ring[0].y) > 0.01) ring.push({ ...ring[0], c: "L" });
  const sides = ring.slice(1);
  const from = (i: number) => (i ? sides[i - 1] : ring[0]);
  const length = (i: number) => Math.hypot(sides[i].x - from(i).x, sides[i].y - from(i).y);
  // How far before the end of each side its corner starts turning
  const turn = sides.map((side, i) => {
    const next = (i + 1) % sides.length;
    return side.c === "L" && sides[next].c === "L" && inside(side) ? Math.min(1.3, length(i) * 0.24, length(next) * 0.24) : 0;
  });
  const along = (i: number, by: number) => {
    const a = from(i), b = sides[i], t = length(i) ? by / length(i) : 0;
    return `${n2(a.x + (b.x - a.x) * t)} ${n2(a.y + (b.y - a.y) * t)}`;
  };
  return `M${along(0, turn.at(-1)!)}` + sides.map((side, i) =>
    turn[i] ? `L${along(i, length(i) - turn[i])}Q${n2(side.x)} ${n2(side.y)} ${along((i + 1) % sides.length, turn[i])}` : said(side)).join("") + "z";
};
/** Where a drawing stands, if it does: a flat foot near the bottom with nothing else reaching the sides */
const footing = (all: Array<{ steps: Step[][]; line?: number; move: Move }>) => {
  let foot = 0, left = 48, right = 0, low = 0;
  for (const { steps, line, move } of all) {
    if (move === "drift" || move === "slide") return;
    for (const part of steps) part.forEach((step, i) => {
      const was = part[i - 1];
      if (step.x < 2.5 || step.x > 45.5) low = 99;
      low = Math.max(low, step.y, was?.y ?? 0);
      if (line || !was || step.c === "A" || Math.abs(step.y - was.y) > 0.01 || Math.abs(step.x - was.x) < 2) return;
      if (step.y > foot + 0.6) [foot, left, right] = [step.y, 48, 0];
      if (step.y > foot - 0.6) [left, right] = [Math.min(left, step.x, was.x), Math.max(right, step.x, was.x)];
    });
  }
  if (foot < 38 || foot > 43.6 || low > foot + 0.7 || right - left < 5) return;
  const half = Math.min((right - left) / 2 + 2.6, 21);
  return O(n2((left + right) / 2), n2(foot + 0.3), n2(half), 1.5);
};

export const paint = ([, ground, shapes, whole, light]: readonly [unknown, Ink, Shape[], Move?, Light?]): PlaceArt => {
  const all = shapes.map(([ink, d, line]) => ({ ink, line, steps: parts(d), move: MOVES.get(d) ?? whole ?? (line ? "draw" : "settle") }));
  const shadow = light?.startsWith("float") ? undefined : footing(all);
  return {
    sky: color(ground),
    shapes: [
      ...(shadow ? [{ ink: ground === "cream" ? SHADE.sand : SHADE[ground as Base], d: shadow, move: whole ?? ("settle" as const) }] : []),
      ...all.map(({ ink, line, steps, move }) => ({
        ink: color(ink),
        // The background showing through a gap stays flat
        shade: light?.endsWith("flat") || ink === ground ? undefined : ink.endsWith("2") ? deeper(color(ink)) : SHADE[ink as Base],
        d: steps.map(soften).join(""),
        line,
        move,
      })),
    ],
  };
};

const plain = new Map<string, PlaceArt>();
export function plainArt(kind: PlaceCategory | FlightPart): PlaceArt {
  let art = plain.get(kind);
  if (!art) plain.set(kind, (art = paint([null, ...PLAIN[kind]])));
  return art;
}
