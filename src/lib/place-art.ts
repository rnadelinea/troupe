import type { FlightPart, PlaceCategory } from "@/types/trip";

/*
 * An emblem for each well-known place, on a 48 grid.
 * One bold symbol, two or three colors, no scenery: closer to a family crest than a picture.
 * Our own drawings, never a venue's logo.
 */
const INK = {
  navy: "#1d3259",
  plum: "#4d3a78",
  blue: "#2c6fb7",
  sky: "#a5d1ea",
  teal: "#1b6f78",
  green: "#28684f",
  leaf: "#86b864",
  gold: "#f2b63d",
  sand: "#ecd3a1",
  cream: "#fbf4e4",
  orange: "#e4713a",
  red: "#c6362b",
  pink: "#f3b1bd",
  rose: "#cf4d72",
  brown: "#6e432a",
  grey: "#8794a6",
} as const;
/** The side of each color that faces away from the light */
const SHADE: Record<keyof typeof INK, string> = {
  navy: "#152645",
  plum: "#3d2d64",
  blue: "#245d9d",
  sky: "#8bbfdd",
  teal: "#145b64",
  green: "#1f5742",
  leaf: "#73a251",
  gold: "#dd9d2b",
  sand: "#dbbd84",
  cream: "#e8dcc2",
  orange: "#ca5b2b",
  red: "#a82a22",
  pink: "#e399a7",
  rose: "#b43c5e",
  brown: "#573421",
  grey: "#717e90",
};
type Base = keyof typeof INK;
/** A color, or with a 2 its shaded side */
type Ink = Base | `${Base}2`;
/** A line or mark drawn in a shaded color, where the fold shades it again */
const deeper = (hex: string) =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.84).toString(16).padStart(2, "0")).join("")}`;
const color = (ink: Ink) => (ink.endsWith("2") ? SHADE[ink.slice(0, -1) as Base] : INK[ink as Base]);
/** A filled shape, or a line when it has a width */
type Shape = [Ink, string, number?];
/** What a shape does, once, when its place is opened */
export type Move = "bloom" | "flicker" | "drift" | "steam" | "sway" | "swing" | "rock" | "slide" | "draw" | "settle";
export interface PlaceArt {
  sky: string;
  shapes: Array<{ ink: string; /** Its right half, when it is folded down the middle */ shade?: string; d: string; line?: number; move: Move }>;
}

const MOVES = new Map<string, Move>();
/** A shape that always moves the same way: waves drift, flames flicker */
const moves = (move: Move, d: string) => {
  MOVES.set(d, move);
  return d;
};

// Shapes
const O = (x: number, y: number, r: number, ry = r) =>
  `M${x - r} ${y}a${r} ${ry} 0 1 1 ${2 * r} 0a${r} ${ry} 0 1 1 ${-2 * r} 0z`;
const B = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;
/** The shaded edge of a ball or a dish, away from the light */
const crescent = (x: number, y: number, r: number) => {
  const k = n2(r * 0.7071);
  return `M${n2(x + k)} ${n2(y - k)}a${r} ${r} 0 0 1 ${n2(-2 * k)} ${n2(2 * k)} ${n2(r * 1.17)} ${n2(r * 1.17)} 0 0 0 ${n2(2 * k)} ${n2(-2 * k)}z`;
};
const many = (f: (x: number) => string, ...xs: number[]) => xs.map(f).join("");
const n2 = (n: number) => Number(n.toFixed(2));
const n1 = (n: number) => Number(n.toFixed(1));
/** One petal pointing `turn` degrees clockwise from up; sharp ones make leaves and flames */
const petal = (turn: number, r: number, w: number, x = 24, y = 24, sharp = false, from = 0) => {
  const a = ((turn - 90) * Math.PI) / 180;
  const at = (along: number, side: number) =>
    `${n1(x + Math.cos(a) * along - Math.sin(a) * side)} ${n1(y + Math.sin(a) * along + Math.cos(a) * side)}`;
  const mid = from + (r - from) * 0.45;
  return sharp
    ? `M${at(from, 0)}Q${at(mid, -w * 1.6)} ${at(r, 0)}Q${at(mid, w * 1.6)} ${at(from, 0)}z`
    : `M${at(from, 0)}C${at(mid, -w * 1.2)} ${at(r, -w * 1.3)} ${at(r, 0)}C${at(r, w * 1.3)} ${at(mid, w * 1.2)} ${at(from, 0)}z`;
};
const flower = (n: number, r: number, w: number, x = 24, y = 24, sharp = false, from = 0, turn = 0) =>
  moves("bloom", Array.from({ length: n }, (_, i) => petal(turn + (i * 360) / n, r, w, x, y, sharp, from)).join(""));
/** Points in and out around a circle: a star, spines or cog teeth */
const star = (n: number, out: number, inn: number, x = 24, y = 24, wide = 0) =>
  moves("bloom", "M" + Array.from({ length: n }, (_, i) => {
    const at = (part: number, r: number) => {
      const a = ((i + part) / n) * 2 * Math.PI - Math.PI / 2;
      return `${n1(x + Math.cos(a) * r)} ${n1(y + Math.sin(a) * r)}`;
    };
    return wide ? [at(-wide, out), at(wide, out), at(wide + 0.08, inn), at(0.92 - wide, inn)].join("L") : [at(0, out), at(0.5, inn)].join("L");
  }).join("L") + "z");
/** A roof with upturned eaves; y is where the eaves sit */
const roof = (x: number, y: number, half: number, h: number, ridge = half * 0.4) =>
  `M${n1(x - half)} ${y}Q${n1(x - half * 0.7)} ${n1(y - h * 0.2)} ${n1(x - ridge)} ${n1(y - h)}H${n1(x + ridge)}Q${n1(x + half * 0.7)} ${n1(y - h * 0.2)} ${n1(x + half)} ${y}z`;
/** Storeys under stacked roofs, narrower toward the spire */
const pagoda = (x: number, base: number, n: number, half: number, step: number, top: Ink, body: Ink): Shape[] => {
  const tiers = Array.from({ length: n }, (_, i) => ({ y: base - step * (i + 0.45), w: half * (1 - (i * 0.5) / n) }));
  const storeys = tiers.map(({ y, w }) => B(n1(x - w * 0.55), n1(y), n1(w * 1.1), n1(step * 0.45))).join("");
  const roofs = tiers.map(({ y, w }) => roof(x, n1(y), w, step * 0.55, w * 0.55)).join("");
  const tip = n1(base - n * step - 4);
  return [[body, storeys], [top, roofs + B(x - 0.5, tip, 1, 6) + O(x, tip, 1.1) + O(x, n1(tip + 2.6), 1.6, 0.7)]];
};
const torii = (x: number, y: number, s: number) =>
  `M${x - 19 * s} ${y}q${19 * s} ${5 * s} ${38 * s} 0l${-1.6 * s} ${5.6 * s}q${-17.4 * s} ${3.4 * s} ${-34.8 * s} 0z` +
  B(x - 15 * s, y + 10.5 * s, 30 * s, 3.4 * s) + B(x - 1.7 * s, y + 5 * s, 3.4 * s, 6 * s) +
  `M${n1(x - 11 * s)} ${n1(y + 5 * s)}h${n1(4 * s)}l${n1(-0.5 * s)} ${n1(26 * s)}h${n1(-4.4 * s)}z` +
  `M${n1(x + 7 * s)} ${n1(y + 5 * s)}h${n1(4 * s)}l${n1(0.9 * s)} ${n1(26 * s)}h${n1(-4.4 * s)}z`;
/** The dark cap along a torii's top beam, and the footings its posts stand in */
const ridge = (x: number, y: number, s: number) => `M${n1(x - 18.4 * s)} ${n1(y + 0.4)}q${n1(18.4 * s)} ${n1(5 * s)} ${n1(36.8 * s)} 0`;
const feet = (x: number, y: number, s: number) => many((side) => B(n1(x + side * 9.4 * s - 3 * s), n1(y + 28 * s), n1(6 * s), n1(3.6 * s)), -1, 1);
/** Little lights strung along an arch */
const bulbs = (r: number, y: number, base: number) =>
  many((a) => O(n1(24 - Math.cos((a * Math.PI) / 180) * r), n1(y - Math.sin((a * Math.PI) / 180) * r), 0.8), 0, 30, 60, 90, 120, 150, 180) +
  many((v) => O(24 - r, v, 0.8) + O(24 + r, v, 0.8), n1(y + (base - y) / 3), n1(y + ((base - y) * 2) / 3));
/** A snow crystal: six arms, each with two pairs of branches */
const flake = (r: number) => {
  const at = (deg: number, len: number, x = 24, y = 24) => [x + Math.sin((deg * Math.PI) / 180) * len, y - Math.cos((deg * Math.PI) / 180) * len];
  return many((a) => {
    const branch = (from: number, len: number) => {
      const [x, y] = at(a, from);
      return many((t) => `M${n1(x)} ${n1(y)}L${at(a + t, len, x, y).map(n1).join(" ")}`, -50, 50);
    };
    return `M24 24L${at(a, r).map(n1).join(" ")}` + branch(r * 0.42, r * 0.26) + branch(r * 0.68, r * 0.3);
  }, 0, 60, 120, 180, 240, 300);
};
const wave = (y: number) => moves("drift", `M5 ${y}q4.75-5 9.5 0t9.5 0 9.5 0 9.5 0`);
const arch = (r: number, base = 40, y = 24) => `M${24 - r} ${base}V${y}a${r} ${r} 0 0 1 ${2 * r} 0V${base}`;
const peak = (x: number, y: number, half: number, base = 39) => `M${x} ${y}L${x + half} ${base}H${x - half}z`;
/** A rounded limestone hill */
const hump = (x: number, y: number, half: number, base = 41) =>
  `M${x - half} ${base}Q${n1(x - half * 0.75)} ${y} ${x} ${y}Q${n1(x + half * 0.75)} ${y} ${x + half} ${base}z`;
const drop = (x: number, y: number, s: number) =>
  moves("flicker", `M${x} ${y}q${12 * s} ${11 * s} ${12 * s} ${21 * s}a${12 * s} ${12 * s} 0 0 1 ${-24 * s} 0q0-${10 * s} ${12 * s}-${21 * s}z`);

const FLAME = moves("flicker", "M25 6q11 10 11 21a12 12 0 0 1-24 0q0-7 5-11 1 5 4 6 0-9 4-16z");
const BOWL = "M7 26h34q0 9-9 13v2H16v-2q-9-4-9-13z";
const HULL = moves("rock", "M5 28h38q-3 11-11 11H16Q8 39 5 28z");
const STEAM = moves("steam", "M18 15q-3.5-3.5 0-7M30 15q-3.5-3.5 0-7");
const TREE = moves("sway", "M24 40Q25 28 22 17");
const FRONDS = moves("sway", many((a) => petal(a, 17, 3.2, 22, 17, true), -105, -62, -15, 35, 72, 112));

// Emblems used by more than one place
const bowl = (ink: Base, ...above: Shape[]): Shape[] => [
  ...above,
  [ink, BOWL],
  [`${ink}2`, "M9.3 33.8Q24 38 38.7 33.8 36.5 37 32 39v2H16v-2q-4.5-2-6.7-5.2z"],
];
const castle = (wall: Ink, top: Base, base: Base): Shape[] => [
  [wall, B(16, 24, 16, 9) + B(19, 14, 10, 7)],
  [top, roof(24, 26, 16, 7, 8) + roof(24, 15, 12, 8, 5) + B(19, 5.5, 1.6, 2.5) + B(27.4, 5.5, 1.6, 2.5)],
  [wall, "M24 18.8l5.2 6.7H18.8z"],
  [`${top}2`, "M24 18.3l6 7.4M24 18.3l-6 7.4", 1.3],
  ["navy", many((x) => B(x, 28, 2.2, 3), 18.2, 22.9, 27.6) + many((x) => B(x, 16.8, 1.8, 2.2), 21, 25.2)],
  [base, "M11 41l3-9h20l3 9z"],
  [`${base}2`, "M15 35h5M23 35h7M14 38h8M25.5 38h8", 0.9],
];
const lantern = (x: number, y: number, r: number, ink: Base, trim: Ink): Shape[] => [
  [trim, `M${x} ${n1(y - r * 1.45)}V${n1(y + r * 1.6)}`, 1.2],
  [trim, B(n1(x - r * 0.45), n1(y - r * 1.08), n1(r * 0.9), n1(r * 2.16))],
  [ink, O(x, y, r, r * 0.88)],
  [`${ink}2`, O(x, y, n1(r * 0.62), n1(r * 0.88)) + O(x, y, n1(r * 0.22), n1(r * 0.88)), n1(r * 0.075)],
];
const cup = (ink: Base, top: Ink): Shape[] => [
  ["cream", moves("steam", "M18.5 11q-2.5-2.5 0-5M26.5 11q-2.5-2.5 0-5"), 2],
  [`${ink}2`, O(22.5, 39.5, 16, 2.2)],
  [ink, "M34 22q8-1 8 5t-9 6", 3.2],
  [ink, "M9 18h27v10q0 11-11 11h-5Q9 39 9 28z"],
  [`${ink}2`, "M31 20v8q0 8-7 11h1q11 0 11-11V18z"],
  [ink, O(22.5, 18, 13.5, 4)],
  [top, O(22.5, 18.3, 11.3, 2.8)],
];
const cabin = (ink: Base, glass: Ink, line: Ink): Shape[] => [
  [line, "M4 14L44 8", 2],
  [line, "M24 11v8", 2.6],
  [line, O(24, 11, 2.4)],
  [ink, "M14 18h20q4 0 4 4v13q0 5-5 5H15q-5 0-5-5V22q0-4 4-4z"],
  [`${ink}2`, "M10 33.5h28V35q0 5-5 5H15q-5 0-5-5z"],
  [glass, B(13, 22, 6.2, 8.5) + B(20.9, 22, 6.2, 8.5) + B(28.8, 22, 6.2, 8.5)],
];
const globe = (band: Base): Shape[] => [
  [`${band}2`, "M6.7 34A20 6 -30 0 1 41.3 14", 3],
  ["cream", O(24, 24, 13)],
  ["cream2", crescent(24, 24, 13)],
  ["sky", "M14 19q5-7 11-6-1 4-5 4-1 4-6 2zM26 28q5-2 8 0-2 5-6 7-3-2-2-7z"],
  [band, "M6.7 34A20 6 -30 0 0 41.3 14", 3.2],
];
/** One of the Golden Bridge's stone hands, palm up; `way` is the side its thumb is on */
const hand = (x: number, way: 1 | -1): Shape[] => {
  const at = (dx: number, y: number) => `${n1(x + dx * way)} ${y}`;
  const finger = (dx: number, tip: number, lean: number) => `M${at(dx, 31)}Q${at(dx + lean * 0.2, tip + 6)} ${at(dx + lean, tip)}`;
  return [
    ["sand2", `M${at(5, 35)}Q${at(9.5, 31)} ${at(8.5, 24.5)}`, 3.2],
    ["sand", finger(-4.6, 15.5, -2.2) + finger(-1.6, 12.5, -0.8) + finger(1.5, 12.8, 0.5) + finger(4.4, 15.8, 1.6), 2.7],
    ["sand", `M${at(-6, 29)}L${at(6, 29)}Q${at(7, 35)} ${at(4, 38)}L${at(4.6, 43)}L${at(-4.6, 43)}L${at(-4, 38)}Q${at(-7, 35)} ${at(-6, 29)}z`],
    ["sand2", `M${at(-3.5, 34)}Q${at(0, 36.5)} ${at(4, 33.5)}M${at(-3, 38.5)}L${at(3, 38.5)}`, 0.9],
  ];
};
const awning = (a: Base, b: Base): Shape[] => [
  [b, "M10 12h28l5 13H5z" + B(9, 25, 2.6, 16) + B(36.4, 25, 2.6, 16)],
  [a, "M10 12h5.6l-3 13H5zM21.2 12h5.6l1 13h-7.6zM32.4 12H38l5 13h-7.6z" + many((x) => `M${x} 25h7.6a3.8 3.8 0 0 1-7.6 0z`, 5, 20.2, 35.4)],
  [b, many((x) => `M${x} 25h7.6a3.8 3.8 0 0 1-7.6 0z`, 12.6, 27.8)],
  ["orange", many((x) => O(x, 32.5, 2.3), 15, 24)],
  ["leaf", many((x) => O(x, 32.5, 2.3), 19.5, 28.5, 33)],
  [b, B(9, 34, 30, 3.4)],
  [`${b}2`, B(9, 36.6, 30, 1)],
];
const sushi: Shape[] = [
  ["cream", "M9 30q0-5 6-5h18q6 0 6 5v3q0 5-6 5H15q-6 0-6-5z"],
  ["cream2", "M9 33q15 2.5 30 0 0 5-6 5H15q-6 0-6-5z"],
  ["orange", "M5 27q3-14 19-14t19 11q1 7-6 5-13-4-26 1-7 2-6-3z"],
  ["orange2", "M5.3 26q6-3.5 18.7-3.5T43 25.5q0 5-6 3.5-13-4-26 1-6 1.5-5.7-4z"],
  ["cream", "M15.5 17l2.5 6.5M23.5 15l2.5 6.5M31.5 16.5l2.3 6", 1.7],
];
const crab: Shape[] = [
  ["red2", "M14 27l-7-3M13 32l-7 2M16 36l-5 5M34 27l7-3M35 32l7 2M32 36l5 5", 2.8],
  ["red", "M13 23L10 17M35 23l3-6", 3],
  ["red", O(24, 30, 13, 9) + "M10 14L7 7a6.5 6.5 0 1 0 8 1zM38 14l3-7a6.5 6.5 0 1 1-8 1z"],
  ["red2", "M11.8 33q12.2 3 24.4 0-2.5 6-12.2 6t-12.2-6z"],
  ["cream", O(20, 27.5, 2.2) + O(28, 27.5, 2.2)],
  ["navy", O(20.4, 27.7, 1.1) + O(27.6, 27.7, 1.1)],
];

/** Most emblems are lit from the left, as if folded down the middle. `flat` ones face sideways and carry their own shade.
 * `move` is for a picture that moves as one thing, such as a boat or a train. */
type Entry = [names: RegExp, sky: Ink, shapes: Shape[], move?: Move, light?: "flat"];
/** The first that matches wins, so narrower names come first */
const ART: Entry[] = [
  [/teamlab/i, "plum", [["rose", flower(8, 18, 5.5)], ["gold", flower(8, 12, 3.6, 24, 24, false, 0, 22.5)], ["cream", O(24, 24, 3.5)]]],
  [/universal studios singapore/i, "red", globe("gold"), undefined, "flat"],
  [/universal studios/i, "navy", globe("gold"), undefined, "flat"],
  [/disney/i, "sky", [["cream", B(17, 20, 14, 20) + B(8, 26, 8, 14) + B(32, 26, 8, 14)], ["blue", "M24 5l8 15H16zM12 15l5.5 11h-11zM36 15l5.5 11h-11z"], ["blue", "M20 40v-6a4 4 0 0 1 8 0v6z"]]],
  [/round ?1|spo-?cha/i, "plum", [["cream", "M17 6q6 0 6 7 0 4-1.5 7 5 6 5 12 0 6-3 9H10.5q-3-3-3-9 0-6 5-12-1.5-3-1.5-7 0-7 6-7z"], ["cream2", "M19 6.3q4 1 4 6.7 0 4-1.5 7 5 6 5 12 0 6-3 9H19q3.5-4 3-10-.5-5-3.5-11 2-7 .5-13.7z"], ["red", B(11.8, 14.6, 10.4, 1.5) + B(11.9, 17.3, 10.2, 1.5)], ["gold", O(33, 32, 9)], ["gold2", crescent(33, 32, 9)], ["plum", O(31, 28.5, 1.3) + O(35, 28.5, 1.3) + O(33, 32, 1.3)]], undefined, "flat"],

  // Da Nang
  [/^da nang museum/i, "blue", [["cream", B(7, 21, 34, 20) + B(20, 12, 8, 9)], ["red", "M24 5l7 7H17z" + B(5, 18, 38, 3.4)], ["blue", many((x) => `M${x} 41V31a3 3 0 0 1 6 0v10z`, 10.5, 21, 31.5)]]],
  [/fine arts museum/i, "plum", [["sand", "M24 8C12 8 5 16 5 25s8 16 18 16c5 0 5-3 4-6s1-5 5-5h5c4 0 6-3 6-7C43 14 35 8 24 8z"], ["red", O(15, 20, 3.4)], ["gold", O(24, 15.5, 3.4)], ["teal", O(33, 19.5, 3.4)], ["rose", O(14.5, 30, 3.4)]], undefined, "flat"],
  [/military zone/i, "green", [["gold", O(24, 24, 17)], ["red", O(24, 24, 14)], ["gold", star(5, 11, 4.4)]]],
  [/dong dinh/i, "leaf", [["green", many((a) => petal(a, 17, 4, 24, 20, true), -58, -20, 20, 58)], ["brown", "M18 17h12v4q8 4 8 11 0 6-6 9H16q-6-3-6-9 0-7 8-11z"], ["sand", "M11 30q13 5 26 0", 2.6]]],
  [/art in paradise/i, "navy", [["gold", "M24 6l16 9-16 9-16-9z"], ["rose", "M8 15l16 9v18L8 33z"], ["sky", "M40 15l-16 9v18l16-9z"]], undefined, "flat"],
  [/ban co peak/i, "green", [["sand", B(8, 8, 32, 32)], ["brown", "M16 8v32M24 8v32M32 8v32M8 16h32M8 24h32M8 32h32", 1.5], ["navy", O(24, 24, 4.4) + O(32, 16, 4.4)], ["cream", O(16, 24, 4.4) + O(24, 32, 4.4)]]],
  [/non nuoc beach/i, "sky", [["brown", "M25 14L20 37", 2.6], ["red", "M6 21Q12 6 27 8t16 19Q24 14 6 21z"], ["cream", "M18 18Q20 11 27 8q5 6 5 13-7-3-14-3z"], ["blue", wave(39), 4]], undefined, "flat"],
  [/stone carving/i, "teal", [["cream", "M9 23l11-5 11 5v14l-11 5-11-5z"], ["grey", "M9 23l11 5v14L9 37z"], ["gold", "M24 21L34 11", 4], ["brown", "M32 5l10 10-5 5L27 10z"]], undefined, "flat"],
  [/fish sauce/i, "orange", [["cream", B(19, 5, 10, 6) + "M19 13h10q0 5 5 8v20H14V21q5-3 5-8z"], ["brown", "M14 27q10-4 20 0v14H14z"], ["gold", "M17 34q6-6 11-1l4-3v8l-4-3q-5 5-11-1z"]], undefined, "flat"],
  [/apec park/i, "sky", [["red", "M30 5L41 19 25 31 17 12z"], ["gold", "M30 5L25 31 17 12z"], ["navy", "M25 31q-9 2-7 7t-9 4", 2.2]], "sway", "flat"],
  [/than tai/i, "teal", [["cream", "M16 24q-4-5 0-9t0-9M24 24q-4-5 0-9t0-9M32 24q-4-5 0-9t0-9", 3], ["sand", "M5 28h38q0 13-13 13H18Q5 41 5 28z"], ["sky", O(24, 28, 19, 4)]], undefined, "flat"],
  [/mikazuki/i, "navy", [["gold", "M29 5A14 14 0 1 0 38 26 12 12 0 1 1 29 5z"], ["sky", wave(36), 3.4], ["sky", wave(42), 3.4]], undefined, "flat"],
  [/helio night/i, "plum", [["gold", star(12, 14, 9.5, 24, 17)], ["cream", B(8, 30, 32, 11)], ["red", many((x) => `M${x} 26h8v4a4 4 0 0 1-8 0z`, 6, 20, 34)], ["orange", many((x) => `M${x} 26h6v4a3 3 0 0 1-6 0z`, 14, 28)]]],
  [/banh xeo/i, "green", [["leaf", petal(-62, 23, 5, 24, 34, true) + petal(62, 23, 5, 24, 34, true)], ["cream2", O(24, 37.5, 20.5, 5)], ["cream", O(24, 36.5, 20.5, 5)], ["gold2", "M6.5 32Q8 9 25.5 8.5T43 32z"], ["orange", O(12.5, 17.5, 3.3) + O(20.5, 11.5, 3.3) + O(30, 11, 3.3) + O(38, 17, 3.3)], ["cream", "M15 16l-2.5-5M17 14l-.5-5M25 12l-1-6M26.5 12l1.5-6M34 14l1.5-5M36 16l4-4.5", 1.3], ["leaf", petal(-15, 9, 2, 23.5, 15, true) + petal(35, 9, 2, 32, 17, true)], ["gold", "M5.5 34.5Q6 14.5 24 14.5T42.5 34.5q-18.5 5-37 0z"], ["gold2", O(14, 25, 1.5) + O(21, 20, 1.2) + O(28.5, 24, 1.8) + O(35, 28, 1.3) + O(20.5, 30, 1.4) + O(29.5, 32, 1.1)], ["gold2", "M9.5 30Q11 18.5 21.5 17.5", 1]], undefined, "flat"],
  [/bun cha ca/i, "blue", bowl("cream", ["gold", O(24, 26, 15, 6)], ["orange", "M11 19q8-9 16-2l6-5v13l-6-4q-8 6-16-2z"], ["cream", O(15.5, 18.5, 1.3)], ["leaf", petal(70, 12, 3, 29, 23, true)]), undefined, "flat"],
  [/madame lan/i, "rose", [["sand", "M24 8L43 27Q24 34 5 27z"], ["brown", "M14 19q10 4 20 0", 1.6], ["red", "M15 30q-1 8 4 11M33 30q1 8-4 11", 2.8]]],
  [/maison 1888/i, "navy", [["gold", star(5, 6, 2.6, 24, 9)], ["cream", "M8 34a16 16 0 0 1 32 0z"], ["gold", B(5, 35.5, 38, 4)]]],

  // Vietnam
  [/hoan kiem|hanoi old quarter/i, "teal", [["leaf", O(24, 10, 4.5, 5) + many((x) => O(x, 17, 4.5) + O(x, 34, 4), 12, 36)], ["gold", O(24, 26, 12, 14)], ["teal", "M24 18l6.5 4v8L24 34l-6.5-4v-8zM24 12v6M24 34v6M17.5 22l-5-2.5M30.5 22l5-2.5M17.5 30l-5 2.5M30.5 30l5 2.5", 1.8]]],
  [/ha long|halong/i, "teal", [["orange", "M22 7Q7 16 8 30h14zM26 5q15 9 16 25H26z"], ["teal", "M8 23l14-6M9 28l13-3M26 15l12 4M26 22l15 4", 1.6], ["cream", "M6 32h36q-3 8-9 8H15q-6 0-9-8z"]], "rock"],
  [/ninh binh/i, "gold", [["green", "M4 34q1-17 7-17t7 17zM30 34q1-19 7-19t7 19z"], ["teal", "M14 34q1-26 10-26t10 26z"], ["cream", wave(39), 3]]],
  [/trang an/i, "sky", [["teal", "M5 32q0-25 19-25t19 25h-9q0-14-10-14T14 32z"], ["brown", "M14 33h20q-2 6-6 6h-8q-4 0-6-6z"], ["gold", "M24 23l7 6H17z"]]],
  [/cafe apartments/i, "brown", [["sand", B(6, 5, 36, 37)], ["gold", many((y) => many((x) => B(x, y, 8, 7.5), 8.5, 20, 31.5), 8.5, 20.5, 32.5)], ["brown", many((y) => many((x) => B(x + 3.6, y, 0.8, 7.5), 8.5, 20, 31.5), 8.5, 20.5, 32.5)], ["red", B(8, 7.5, 9, 2.6) + B(31, 19.5, 9, 2.6)], ["teal", B(19.5, 7.5, 9, 2.6) + B(8, 31.5, 9, 2.6)], ["orange", B(8, 19.5, 9, 2.6) + B(19.5, 31.5, 9, 2.6)], ["rose", B(31, 7.5, 9, 2.6)], ["blue", B(19.5, 19.5, 9, 2.6)], ["plum", B(31, 31.5, 9, 2.6)], ["sand2", many((y) => B(6, y, 36, 1.3), 16.6, 28.6, 40.7)], ["leaf", O(10, 15, 1.6) + O(38, 27, 1.6) + O(21.5, 27, 1.6) + O(33.5, 15, 1.6) + O(27, 39, 1.6)]], undefined, "flat"],
  [/banh trang/i, "navy", [["sand", O(24, 24, 17)], ["orange", O(24, 24, 13)], ["cream", O(18, 20, 3.5) + O(30, 21, 3) + O(23, 31, 3.5)], ["leaf", O(25, 15, 2) + O(32, 29, 2) + O(16, 28, 2)]], undefined, "flat"],
  [/banh mi/i, "green", [["leaf", "M12 42q-5-5 1-12L30 13q7-6 12-1t-1 12L24 41q-7 6-12 1z"], ["red", "M10.3 40.3q-5-5 1-12L28.3 11.3q7-6 12-1t-1 12L22.3 39.3q-7 6-12 1z"], ["gold", "M8 38q-5-5 1-12L26 9q7-6 12-1t-1 12L20 37q-7 6-12 1z"], ["gold2", "M8 38q5 2 11-4l17-17q3-4 3-7 3 5-2 10L20 37q-7 6-12 1z"], ["cream", "M13.5 25l5 5M19.5 19l5 5M25.5 13l5 5", 2.6]], undefined, "flat"],
  [/egg coffee|giang/i, "brown", cup("cream", "gold"), undefined, "flat"],
  [/bun cha/i, "leaf", bowl("cream", ["gold2", O(24, 26, 15.5, 5.5)], ["cream", "M12 25q3-4 6 0M17 24.5q3-4 6 0M25 24.5q3-4 6 0M30 25q3-4 6 0", 1.2], ["brown", O(17.5, 21.5, 6.5, 4.3) + O(30.5, 21.5, 6.5, 4.3)], ["brown2", "M14.5 19.5l3 4M18.5 18.8l3 4M27.5 19.5l3 4M31.5 18.8l3 4", 1.2], ["green", petal(-28, 13, 3, 24, 22, true) + petal(28, 13, 3, 24, 22, true) + petal(0, 15, 3.2, 24, 22, true)]), undefined, "flat"],
  [/bun bo/i, "red", bowl("cream", ["gold", O(24, 26, 15.5, 5.5)], ["gold", "M19 11v13M22 10.5v14M25 10v14.5M28 9.5v14.5", 1.7], ["brown", O(13.5, 25, 4, 2.3) + O(34.5, 25, 4, 2.3)], ["leaf", O(31, 23.5, 1.4, 0.9) + O(17, 26.5, 1.4, 0.9) + O(28, 27, 1.4, 0.9)], ["brown", "M11 14L43 5.5M11 17L43 10.5", 2]), undefined, "flat"],
  [/mi quang/i, "teal", bowl("cream", ["gold", O(24, 26, 15, 6)], ["orange", "M16 23Q14 10 25 10q8 0 8 7", 6.5], ["orange", petal(150, 10, 3, 32.5, 15, true) + petal(200, 10, 3, 32.5, 15, true)], ["cream", "M18 13l3.5 3M24 9l1 4.5", 1.6]), undefined, "flat"],
  [/\bpho\b/i, "gold", bowl("red", ["cream", O(24, 26, 15, 6)], ["brown", flower(8, 11, 2.4, 24, 16, true)], ["gold", O(24, 16, 1.6)]), undefined, "flat"],
  [/train street/i, "sand", [["red", "M12 14q0-7 7-7h10q7 0 7 7v20H12z"], ["cream", B(16, 13, 16, 9) + O(17.5, 28, 2.4) + O(30.5, 28, 2.4)], ["brown", "M14 35l-5 6M34 35l5 6M11 38.5h26", 2.6]], "slide"],
  [/temple of literature/i, "red", [["gold", roof(24, 16, 18, 8, 7) + B(23, 5, 2, 4)], ["gold2", B(12, 16, 24, 2.4)], ["cream", B(12.5, 18.4, 3.4, 20) + B(32.1, 18.4, 3.4, 20)], ["gold", star(12, 8.6, 6.4, 24, 27.5)], ["red", O(24, 27.5, 4.4)], ["cream", O(24, 27.5, 2.1)], ["gold", B(9, 38.4, 30, 3)]]],
  [/water puppet/i, "navy", [["red", "M17 12q5-8 14-5l-1 7zM25 27l7 4.5-9 1.5z"], ["gold", "M13 28Q9 12 24 9q11 0 12 11l5-3v11l-6-3q-4 6-11 5z"], ["gold2", "M12.3 23.5q9 4 19.5 4-3.5 3-7.8 2.5L13 28z"], ["cream", O(19.5, 17, 3)], ["navy", O(19.2, 17, 1.6)], ["orange", "M26 14.5q2.5 3 0 6M30 14.5q2 3 0 5.5", 1.5], ["sky", wave(34), 3.4], ["sky2", wave(40), 3.4]], "rock", "flat"],
  [/dong xuan/i, "plum", [["gold", "M4 21L24 7l20 14z"], ["plum", O(24, 16, 2.4)], ["gold2", B(6, 21.6, 36, 2.6)], ["cream", many((x) => `M${x} 40V31a5.5 5.5 0 0 1 11 0v9z`, 5.5, 18.5, 31.5)], ["plum", many((x) => `M${x} 40V32.5a2.5 2.5 0 0 1 5 0V40z`, 8.5, 21.5, 34.5)]]],
  [/lotte center|observation deck \(65f\)/i, "sky", [["navy", "M15 42l2-31 14-6 2 37z"], ["navy2", "M25 7.6L31 5l2 37h-8z"], ["sky", many((y) => B(18.6, y, 4.8, 1.5) + B(26.4, y, 4.4, 1.5), 22, 25.6, 29.2, 32.8, 36.4)], ["gold", "M14 13.5h20v4.5H14z"], ["navy", many((x) => B(x, 14.7, 2.2, 2.1), 16.5, 20.7, 25, 29.3)], ["cream", O(9, 33, 3.5, 2.3) + O(13, 34, 4, 2.5) + O(37, 25, 4, 2.4) + O(41, 24, 3, 2.2)]], undefined, "flat"],
  [/ba na hills|golden bridge/i, "sky", [["leaf", peak(11, 23, 12, 42) + peak(38, 21, 11, 42)], ["green", peak(24, 25, 14, 42)], ...hand(13.5, 1), ...hand(34.5, -1), ["gold2", "M2 32Q24 20 46 32", 1.6], ["gold", "M2 29Q24 17 46 29", 3.6], ["gold2", "M2 24.5Q24 12.5 46 24.5M6 23v4M12 20.4v4M18 18.8v4M24 18.4v4M30 18.8v4M36 20.4v4M42 23v4", 0.9]], undefined, "flat"],
  [/marble mountain/i, "gold", [["green2", hump(10, 22, 8) + hump(39, 20, 8)], ["green", hump(18, 17, 9) + hump(32, 15, 9)], ["leaf", hump(25, 19, 11)], ["cream", "M21.5 41v-7a3.5 3.5 0 0 1 7 0v7z"], ["brown", "M23 41v-6.5a2 2 0 0 1 4 0V41z"], ["cream", B(23, 11, 4, 9)], ["red", roof(25, 19, 5.5, 3, 2.6) + roof(25, 14.5, 4.3, 2.8, 2) + roof(25, 10.5, 3.2, 3, 0.8)]], undefined, "flat"],
  [/be man|hai san/i, "sky", crab, "rock", "flat"],
  [/my khe beach|lady buddha|son tra peninsula/i, "blue", [["gold", O(24, 16, 11)], ["gold2", O(24, 16, 8.7), 0.9], ["cream", "M24 7q7 0 7 9 0 3-1 5 5 3 6 18H12q1-15 6-18-1-2-1-5 0-9 7-9z"], ["cream2", "M18.5 25q1.5 7-1.5 13M29.5 25q-1.5 7 1.5 13", 1.1], ["sand", O(24, 16, 3.6, 4.6)], ["brown", "M21.7 16.4q.9.8 1.8 0M24.5 16.4q.9.8 1.8 0M23.1 19q.9.5 1.8 0", 0.6], ["brown", "M20.2 14.8q0-5 3.8-5t3.8 5q-3.8-3.2-7.6 0z"], ["sand", petal(0, 6.5, 1.8, 24, 30, true)], ["pink", "M10 42q1-5 4.7-4 1.3-2.5 4.6 0 2-2.5 4.7-.5 2.7-2 4.7.5 3.3-2.5 4.6 0 3.7-1 4.7 4z"]]],
  [/dragon bridge/i, "navy", [["cream", "M9 40V31M15 40V24M21 40V29M27 40V26", 0.8], ["orange", "M11 20l1-6 4 4zM17 19l5-4 0 6zM26 24l4-4 1.5 5zM28 17l-5-3 6-1z"], ["gold", "M3 35Q9 33 11 25.5t7-3.5q4 1 6 5t6-1q2-6 3-9", 5], ["gold2", "M5 35Q10.5 33 12.5 26.5t5-2.7q3 1 5 4.7t7.5 0q3-5 4-10", 1.2], ["orange", "M36 9.5q-5 0-8-5 6-.5 11 3.5z"], ["gold", "M31 17q-.5-8 6-8.5l5.5 2.5q2 1 1.3 2.7l-4.3 1 3.5 1.6q-.8 2.7-4.5 2.7-6 .5-7.5-2z"], ["cream", O(37.2, 12.3, 1.5)], ["navy", O(37.5, 12.4, 0.8)], ["red", petal(95, 6.5, 1.7, 41.5, 16.5, true)], ["red", "M3 40.5h42", 3]], undefined, "flat"],
  [/swing bridge/i, "navy", [["gold", "M24 8L6 32M24 8l18 24M24 17L13 32M24 17l11 15", 2], ["cream", B(22, 6, 4, 34)], ["rose", B(4, 31, 40, 4)]]],
  [/han river/i, "plum", [["gold", "M29 6A10 10 0 1 0 39.5 18.5 8.6 8.6 0 0 1 29 6z"], ["cream2", "M13 22.5h20l3 5.5H11z"], ["orange", many((x) => B(x, 24, 3, 2.4), 15, 20.5, 26)], ["cream", HULL], ["orange", many((x) => O(x, 33, 1.8), 15, 24, 33)], ["gold", "M6.5 29.7h35", 1.3]], "rock", "flat"],
  [/cong caphe/i, "leaf", [["brown", O(24, 26, 16)], ["brown2", crescent(24, 26, 16)], ["cream", O(24, 26, 12.5)], ["cream2", crescent(24, 26, 12.5)], ["sky", O(24, 26, 8)], ["cream", O(20.5, 24, 2) + O(22.5, 29.5, 1.4)], ["red", "M25 27L34 6", 3.2]], undefined, "flat"],
  [/han market/i, "pink", [["cream", B(18.5, 38, 4.5, 5) + B(25, 38, 4.5, 5)], ["rose", "M20 8q4 2 8 0l4.5 3 5.5 15-3.7 1.5-4.5-9.5-.4 5L34 40H14l4.6-17-.4-5-4.5 9.5L10 26l5.5-15z"], ["rose2", "M24 24v16M18.6 23q5.4 2 10.8 0", 0.9], ["gold", "M20.3 6h7.4v3.2q-3.7 1.5-7.4 0z"], ["gold", "M24.5 9.5q3 2.5 4.5 6", 0.9], ["pink", flower(5, 2.8, 1.1, 19.5, 34) + flower(5, 2.2, 0.9, 28.5, 36) + flower(5, 1.8, 0.7, 21.5, 28.5)], ["gold", O(19.5, 34, 0.7) + O(28.5, 36, 0.6)]]],
  [/hoi an (ancient|old)/i, "gold", lantern(24, 23, 14, "red", "brown"), "swing", "flat"],
  [/basket boat/i, "teal", [["gold", "M7 25h34q0 14-17 14T7 25z"], ["gold2", "M8.7 31.5h30.6Q36 39 24 39T8.7 31.5z"], ["brown", "M7.5 26h33", 2.4], ["brown", "M10.5 33h27M14 36.5h20M16 27l2 11M24 27v12M32 27l-2 11", 0.9], ["cream", "M33 9L21 28", 2.6], ["cream", O(34, 8, 3.2, 4.5)]], "rock", "flat"],
  [/hoi an memories/i, "plum", [["cream", "M21 19h6l2.5 6L35 41q-11 2.5-22 0l5.5-16z"], ["cream2", "M20.5 28l-3 13.5M27.5 28l3 13.5", 0.9], ["navy", "M20.5 17h7q1.5 7 .5 12-4 2.5-8 0-1-5 .5-12z"], ["gold", "M24 5Q31 13 41 19q-17 5-34 0Q17 13 24 5z"], ["gold2", "M24 6q-3 8-9 13.5M24 6v15M24 6q3 8 9 13.5", 0.8], ["orange", O(8.5, 32, 3, 3.4) + O(40, 30, 3, 3.4)], ["gold", "M8.5 26v2.5M40 24v2.5M8.5 35.5v3M40 33.5v3", 1]]],
  [/morning glory|white rose/i, "green", [["cream", flower(6, 17, 7.5)], ["pink", flower(6, 11, 5, 24, 24, false, 0, 30)], ["rose", O(24, 24, 3)]]],
  [/\bmot\b.*tea|faifo/i, "sand", [["leaf", "M30 16L34 3", 2.2], ["pink", petal(-32, 13, 3.6, 23, 17) + petal(32, 13, 3.6, 23, 17)], ["rose", petal(0, 13.5, 3.6, 23, 17)], ["cream", "M11 15h26l-3.5 25q-.3 2-2.3 2H16.8q-2 0-2.3-2z"], ["orange", "M13.2 20h21.6l-2.7 19H15.9z"], ["orange2", "M24 20h10.8l-2.7 19H24z"], ["gold", "M17 23l5-1 1 4.5-5 1zM25.5 25l4.5-2 2 4-4.5 2zM19 31l4.5-.5.5 4.5-4.5.5z"]], undefined, "flat"],
  [/hoi an night market/i, "navy", [...lantern(12, 19, 6.5, "gold", "red"), ...lantern(36, 19, 6.5, "gold", "red"), ...lantern(24, 27, 8.5, "red", "gold")], "swing", "flat"],
  [/cu chi/i, "green", [["leaf", arch(18, 40, 26) + "z"], ["brown", arch(12.5, 40, 27) + "z"], ["navy", arch(7, 40, 30) + "z"]]],
  [/mekong/i, "leaf", [["brown", TREE, 4], ["green", FRONDS], ["brown2", O(20.4, 19, 1.9) + O(24.2, 19.6, 1.9)], ["cream", wave(40), 3]], undefined, "flat"],
  [/chao phraya/i, "navy", [["gold", "M4 18q4 16 14 16h12q11 0 14-20-7 10-13 12H18Q9 26 4 18z"], ["red", roof(24, 25, 10, 9, 2)], ["sky", wave(40), 3]], "rock"],
  [/saigon river|dinner cruise$/i, "blue", [["gold", B(21.5, 7, 5, 6)], ["cream", "M12 20h24v9H12zM17 12h14v7H17z"], ["navy", many((x) => B(x, 14, 2.4, 2.6), 19, 22.8, 26.6) + many((x) => B(x, 21.5, 2.6, 2.4), 15, 19.5, 26, 30.5)], ["red", "M6 27l18-5 18 5-6 11H12z"], ["cream", many((x) => O(x, 31.5, 1.3), 16, 24, 32)], ["sky", wave(41), 3]], "rock"],
  [/landmark 81/i, "orange", [["navy", B(23.4, 3, 1.2, 5) + B(20.8, 7, 6.4, 34) + B(13.6, 15, 6, 26) + B(28.4, 12, 6, 29) + B(6.8, 25, 5.6, 16) + B(35.6, 22, 5.6, 19)], ["gold", many((y) => B(23, y, 2, 1.6), 11, 15.5, 20, 24.5, 29, 33.5) + many((y) => B(15.6, y, 2, 1.6), 19, 24.5, 30, 35.5) + many((y) => B(30.4, y, 2, 1.6), 16, 21.5, 27, 32.5) + many((y) => B(8.6, y, 2, 1.6), 28.5, 34) + many((y) => B(37.4, y, 2, 1.6), 26, 32)]]],
  [/independence palace|war remnants/i, "green", [["cream", B(6, 18, 36, 4) + B(6, 36, 36, 4) + many((x) => B(x, 24, 3.6, 10), 7, 14.5, 22.2, 30, 37.4)], ["red", "M23 5h12v8H25v5h-2z"]]],
  [/central post office|notre-dame & book/i, "gold", [["cream", B(6, 12, 36, 25)], ["cream2", "M7 36l13-11.5M41 36L28 24.5", 1.3], ["red", "M6 12h36L24 28z"], ["brown", "M6 12l18 16 18-16", 1.6], ["gold", O(24, 25.5, 4)], ["gold2", star(5, 2.6, 1.2, 24, 25.5)]]],
  [/ben thanh market|^ben thanh/i, "blue", [["cream", B(15, 14, 18, 26) + B(5, 28, 38, 12)], ["red", "M24 5l13 9H11zM3.5 28l3-3.5h8.5V28zM44.5 28l-3-3.5H33V28z"], ["navy", O(24, 21, 4.5)], ["cream", O(24, 21, 3.3)], ["navy", "M24 18.8V21l1.6 1.1", 0.9], ["blue", "M19.5 40v-6a4.5 4.5 0 0 1 9 0v6z" + many((x) => `M${x} 40v-4.5a2 2 0 0 1 4 0V40z`, 8, 36)]]],
  [/pizza/i, "teal", [["gold", "M9 15q15-10 30 0L24 42z"], ["brown", "M8 14q16-10 32 0", 4.5], ["orange", "M9.5 13q14.5-8 29 0", 1.3], ["red", O(20, 20, 3.2) + O(29, 22, 3.2) + O(23.5, 30, 2.8)], ["leaf", petal(50, 5.5, 1.8, 22, 25.5, true) + petal(-70, 5, 1.7, 28, 16.5, true)]]],
  [/fansipan/i, "blue", [["cream", peak(24, 14, 20, 40)], ["blue", "M10 40l8-9 4 4 5-7 5 7 4-4 4 9z"], ["red", "M24 5l11 4-11 5z"], ["red", "M24 6v10", 2]]],
  [/cat cat|muong hoa/i, "gold", [["green", "M3 41Q9 19 24 19t21 22z"], ["leaf", "M12.5 26.5q11.5-4 23 0M8.5 32q15-5.5 31 0M5.5 38q18-6 37 0", 2.3], ["cream", B(19, 12.5, 10, 8)], ["brown", "M15 13.5l9-8.5 9 8.5z" + B(22.3, 15.5, 3.4, 5)]]],
  [/moana sapa|ham rong/i, "rose", [["gold", O(24, 18, 12)], ["gold2", crescent(24, 18, 12)], ["cream", O(13, 32, 7) + O(24, 28, 9) + O(35, 32, 7) + B(13, 30, 22, 9)], ["cream2", "M6.2 33.5q1.3 5.5 6.8 5.5h22q5.5 0 6.8-5.5-4.3 3-9 1.5-4 2.5-8.8 2.5t-8.8-2.5q-4.7 1.5-9-1.5z"]], undefined, "flat"],
  [/hotpot/i, "navy", [["cream", STEAM, 2.8], ["red", O(24, 24, 15, 6)], ["cream", O(28, 22, 3.2, 2)], ["leaf", petal(75, 8.5, 2.4, 13, 23.5, true)], ["gold", "M5 24h38v4h-3q-1 12-11 12H19Q9 40 8 28H5z"], ["gold2", "M9.6 34h28.8q-2.4 6-9.4 6H19q-7 0-9.4-6z"]], undefined, "flat"],
  [/hang mua|mua cave/i, "gold", [["green", peak(24, 7, 19, 40)], ["cream", "M24 13l-5 7 9 5-13 6 18 7", 3]]],
  [/tam coc|bich dong/i, "green", [["brown", "M20 21h8l3 8H17z"], ["gold", "M24 9l13 13H11z"], ["gold2", "M24 10l-6 11.5M24 10l6 11.5", 0.9], ["cream", "M4 27q20 9 40 0-3 12-13 12H17Q7 39 4 27z"], ["leaf", wave(43), 2]], "rock"],
  [/hon thom/i, "teal", [...cabin("orange", "cream", "cream")], "swing", "flat"],
  [/vinwonders|safari/i, "plum", [["cream", "M24 24L13 41M24 24l11 17", 3], ["gold", O(24, 22, 14), 3], ["gold", "M24 8v28M10 22h28M14 12l20 20M34 12L14 32", 1.6], ["rose", many((x) => O(x, 22, 3), 10, 38) + O(24, 8, 3) + O(24, 36, 3) + O(14, 12, 3) + O(34, 12, 3) + O(14, 32, 3) + O(34, 32, 3)]]],
  [/kiss bridge|sunset town/i, "orange", [["gold", O(24, 27, 8.5)], ["gold2", "M15.7 29.5q8.3 2.5 16.6 0-1 6-8.3 6t-8.3-6z"], ["cream2", "M7 27.5V38M13.5 20.5V38M41 27.5V38M34.5 21.5V38", 1.5], ["cream", "M3 32Q9 17 22 14.5M45 32Q39 19 26 18", 3], ["cream2", "M4 27.5Q10 13.5 22 11M44 27.5Q38 15.5 26 14.5", 0.9], ["red", wave(38), 3], ["red2", wave(43), 2.6]], undefined, "flat"],
  [/duong dong/i, "navy", [["cream", "M4 38L44 10", 2.4], ["orange2", "M17 20l4-7 6 5zM24 33l7 3-1-7z"], ["orange", "M9 34q0-16 21-16l3-9 6 6-9 3Q30 39 9 34z"], ["orange2", "M20 22q4 5 1.5 12M25 20q3.5 5 1.5 11", 1.4], ["cream", O(15.5, 29.5, 2.3)], ["navy", O(15.3, 29.7, 1.2)]], "rock", "flat"],
  [/citadel|imperial city of hue/i, "gold", [["red", roof(24, 21, 18, 9, 8)], ["brown", "M6 40V24h36v16h-5v-6a3.5 3.5 0 0 0-7 0v6h-2v-7a4 4 0 0 0-8 0v7h-2v-6a3.5 3.5 0 0 0-7 0v6z"]]],
  [/thien mu/i, "sky", [...pagoda(24, 41, 7, 13.5, 4.8, "red", "sand")]],
  [/datanla|alpine coaster/i, "green", [["leaf", peak(9, 14, 6, 28) + peak(39, 14, 6, 28) + peak(9, 20, 7.5, 36) + peak(39, 20, 7.5, 36)], ["cream2", "M17 23v19M24 17v25M31 23v19", 1.8], ["cream", "M3 38Q10 38 14 27.5T24 17t10 10.5T45 38", 3], ["sand", O(19.5, 6.5, 2.5) + O(28.5, 6.5, 2.5)], ["gold", "M16.7 6.3a2.8 2.8 0 0 1 5.6 0zM25.7 6.3a2.8 2.8 0 0 1 5.6 0z"], ["red", "M13.5 9h21q1.5 0 1 1.5l-1 3q-.5 1.5-2 1.5h-17q-1.5 0-2-1.5l-1-3q-.5-1.5 1-1.5z"], ["red2", "M13 12h22l-.8 2q-.5 1-1.7 1h-17q-1.2 0-1.7-1z"], ["gold", star(5, 1.9, 0.9, 24, 11.5)]], undefined, "flat"],
  [/crazy house/i, "plum", [["orange", "M9 42q5-8 3-15-7-2-7.5-10 4 3.5 8 3.5Q13 9 24 5q11 4 11.5 15.5 4 0 8-3.5-.5 8-7.5 10-2 7 3 15-4-2-7 0-4-2-8 0-4-2-8 0-3-2-7 0z"], ["orange2", "M24 5q11 4 11.5 15.5 4 0 8-3.5-.5 8-7.5 10-2 7 3 15-4-2-7 0-2-1-4-1 2-10 1-20T24 5z"], ["leaf", O(5, 15, 3.3) + O(8.5, 12.5, 2.8) + O(43, 15, 3.3) + O(39.5, 12.5, 2.8)], ["gold", O(23, 15, 3.3, 4) + O(17.5, 26, 2.4, 3) + O(29.5, 25, 2.4, 3) + "M20 41v-5a3.7 3.7 0 0 1 7.4 0v5q-3.7-1.5-7.4 0z"], ["brown", "M23 11v8M19.7 15h6.6M17.5 23v6M29.5 22v6", 0.9]], undefined, "flat"],
  [/cham sculpture/i, "orange", [["cream", O(11, 20, 7.5, 10) + O(37, 20, 7.5, 10)], ["sand", O(24, 20, 10.5, 11.5)], ["orange", "M24 22q0 12-1 14 0 5 7 3", 9], ["sand", "M24 22q0 12-1 14 0 5 7 3", 5.8], ["red", "M24 4l6 8H18z"], ["brown", O(19, 18, 1.6) + O(29, 18, 1.6)]], undefined, "flat"],
  [/da nang cathedral/i, "pink", [["rose", "M24 10l8 13v17H16V23zM7 29l7-4v15H7zM41 29l-7-4v15h7z"], ["cream", B(22.8, 3, 2.4, 9) + B(20, 5.2, 8, 2.4)], ["cream", O(24, 24, 3) + "M20.5 40v-5a3.5 3.5 0 0 1 7 0v5z"]]],
  [/my son sanctuary/i, "leaf", [["red", "M24 5l4 7h2.5v5H33v6h2.5v17h-23V23H15v-6h2.5v-5H20z"], ["gold", B(17.5, 16.2, 13, 1.4) + B(15, 22.2, 18, 1.4) + B(23.2, 3, 1.6, 4)], ["cream", "M19 40v-8l5-6 5 6v8z"], ["brown", "M21.5 40v-6.5l2.5-3 2.5 3V40z"]]],
  [/^con market/i, "teal", [["leaf", petal(35, 9, 2.4, 24, 10, true)], ["orange", O(16, 21, 6.5)], ["orange2", crescent(16, 21, 6.5)], ["rose", O(32, 21, 6.5)], ["rose2", crescent(32, 21, 6.5)], ["gold", O(24, 16, 7)], ["gold2", crescent(24, 16, 7)], ["cream", "M7 25h34l-5 15H12z"], ["cream2", "M10 30h28M11.7 35h24.6M17 27l2 12M24 27v12M31 27l-2 12", 1.1]], undefined, "flat"],
  [/hai van/i, "blue", [["green", peak(24, 7, 21, 40)], ["cream", "M24 14q-8 5 0 9t0 9-3 7", 3.6], ["blue", "M24 14.5q-7 4.5 0 8.5t0 9-2.5 6.5", 0.7], ["cream", "M24 7l3 4.7-3 1.3-3-1.3z"]]],

  // Japan
  [/meiji/i, "green", [["sand", torii(24, 9, 1)], ["brown", feet(24, 9, 1)]]],
  [/fushimi/i, "cream", [["red", torii(24, 6, 1.12)], ["navy", ridge(24, 6, 1.12), 2], ["navy", feet(24, 6, 1.12)], ["orange", torii(24, 19, 0.72)], ["navy", ridge(24, 19, 0.72), 1.4], ["navy", feet(24, 19, 0.72)]]],
  [/kinkaku/i, "green", [["gold", roof(24, 17, 13, 8, 2) + B(16, 17, 16, 5) + roof(24, 27, 18, 6, 10) + B(11, 27, 26, 6) + B(23.2, 5, 1.6, 6)], ["brown", many((x) => B(x, 18.6, 2.6, 2.8), 18.5, 22.7, 26.9) + many((x) => B(x, 29, 2.8, 3.2), 13.5, 18.6, 26.6, 31.7)], ["gold2", B(9, 33, 30, 1.6)], ["cream", "M8 37.5h32M14 41.5h20", 2]]],
  [/osaka castle illum/i, "plum", castle("rose", "gold", "rose")],
  [/osaka castle/i, "sky", castle("cream", "green", "navy")],
  [/nagoya castle/i, "red", [...castle("cream", "teal", "navy"), ["gold", petal(-35, 9, 2.4, 19, 9, true) + petal(35, 9, 2.4, 29, 9, true) + petal(-5, 7, 2, 19, 9, true) + petal(5, 7, 2, 29, 9, true)]]],
  [/kuromon/i, "teal", [["gold", star(18, 17.5, 13, 22, 24) + "M33 24l11-7v14z"], ["cream", "M9.5 26h25a12.5 12.5 0 0 1-25 0z"], ["cream2", "M11 31h22q-3.5 7.5-11 7.5T11 31z"], ["gold2", "M24 21l7 2.5-6 4.5zM36 24h6", 1], ["cream", O(17, 20, 3.2)], ["navy", O(16.7, 20, 1.9)], ["orange", O(10.8, 25.5, 1.8, 1.3)]], "rock", "flat"],
  [/tsukiji|toyosu|senkyaku/i, "navy", sushi, "slide", "flat"],
  [/shibuya sky/i, "orange", [["gold", O(24, 17, 12.5)], ["navy", "M11 20l13 5.5V42H11z"], ["navy2", "M37 20l-13 5.5V42h13z"], ["cream", "M11 20l13-5.5L37 20l-13 5.5z"], ["orange", O(24, 20, 5.5, 2.3), 1], ["sky", "M13.5 26l8 3.4M13.5 30.5l8 3.4M13.5 35l8 3.4M34.5 26l-8 3.4M34.5 30.5l-8 3.4M34.5 35l-8 3.4", 1.3], ["navy", O(20.5, 12.5, 1.3) + O(24.5, 11.8, 1.3) + "M19.2 14.3h2.6l.4 4.7h-3.4zM23.2 13.6h2.6l.4 4.9h-3.4z"]], undefined, "flat"],
  [/shibuya/i, "navy", [["cream", many((x) => B(x, 8, 4.5, 32), 8, 17.2, 26.4, 35.6)], ["red", O(24, 24, 8)], ["cream", O(24.5, 19.7, 1.5)], ["cream", "M24.3 22.5l-.5 3.5 2.3 3.5M23.8 26l-2.6 3.5M24.3 22.5l3 1.8M24.3 22.5l-2.9 1.7", 1.4]]],
  [/senso-?ji|asakusa|kaminarimon/i, "gold", [["navy", B(15, 5, 18, 5) + B(15, 38, 18, 5)], ["red2", B(14, 10, 20, 2) + B(14, 36, 20, 2)], ["red", O(24, 24, 15.5, 13)], ["red2", "M11 18h26M9 22h30M9 26h30M11 30h26", 0.9], ["navy", "M24 15v18M19 20h10M19 27h10", 3]], "swing"],
  [/tokyo tower/i, "sky", [["red", "M23 4h2q1 22 14 36h-8q-2-7-7-7t-7 7H9Q22 26 23 4z"], ["sky", "M22.5 18l3 4.5M25.5 18l-3 4.5M18 32l4-3M30 32l-4-3M15 37l3-3M33 37l-3-3", 0.9], ["cream", B(17.5, 25, 13, 3) + B(20.8, 15.5, 6.4, 1.8)]]],
  [/skytree/i, "plum", [["cream", "M23.3 3h1.4l5.3 38H18z"], ["plum", "M22 29l5 4.5M26 29l-5 4.5M21.2 35l6 5M26.8 35l-6 5", 0.8], ["gold", "M18 16h12l-2 4.5h-8zM17 24h14l-2.3 4.5h-9.4z"], ["gold2", B(17.5, 15, 13, 1.6) + B(16.5, 23, 15, 1.6)]]],
  [/\bfuji\b/i, "sky", [["red", O(24, 16, 10)], ["navy", "M3 40Q15 32 19 17h10q4 15 16 23z"], ["cream", "M19 17h10l3 9-4-2-4 4-4-4-4 2z"]]],
  [/omoide|yakitori/i, "navy", [["sand", "M9 42L38 6", 2.4], ["orange", O(17, 32, 6) + O(31, 15, 6)], ["orange2", crescent(17, 32, 6) + crescent(31, 15, 6)], ["leaf", O(24, 23.5, 5)], ["green", crescent(24, 23.5, 5)], ["cream", "M13.5 31q.5-2.5 2.5-3M27.5 14q.5-2.5 2.5-3", 1.2]], undefined, "flat"],
  [/shinkansen|bullet train/i, "sky", [["navy", "M3 39.5h42", 1.8], ["cream", "M4 14h18q15 2 22 16 1 6-4 6H4z"], ["cream2", "M4 32h40.5q-.5 4-4.5 4H4z"], ["blue", "M4 27h37.8l1.9 3.4H4z"], ["navy", "M26 17.5q6 2 9.5 7H26z" + many((x) => `M${x} 18h3.4v4.5h-3.4z`, 6, 11.5, 17)], ["gold", O(39.5, 28.7, 1)]], "slide", "flat"],
  [/nishiki/i, "red", [["cream", "M5 9h26v15Q12 25 5 9z"], ["cream2", "M7 13q7 9.5 24 9.3V24Q12 25 5 9z"], ["gold", "M31 9h11q2 0 2 2v2q0 2-2 2H31z"], ["brown", O(35, 12, 0.9) + O(39.5, 12, 0.9)], ["leaf", many((x) => O(x, 35, 4.5), 11, 24, 37)], ["cream", many((x) => O(x, 35, 2.8), 11, 24, 37)], ["leaf", many((x) => O(x, 35, 1.3), 11, 24, 37)]], undefined, "flat"],
  [/dotonbori|takoyaki/i, "gold", [["red", "M13 26q0 9-7 10M20 29q0 8-5 11M28 29q0 8 5 11M35 26q0 9 7 10", 5], ["red", O(24, 19, 13)], ["cream", "M11.5 14.5q12.5-5.5 25 0l-.4 3.2q-12.1-4.7-24.2 0z"], ["blue", O(24, 13.5, 1.5)], ["cream", O(19, 22, 2.8) + O(29, 22, 2.8)], ["navy", O(19.4, 22.2, 1.4) + O(28.6, 22.2, 1.4)], ["red2", O(24, 27, 2.3)], ["pink", O(8, 35.5, 0.8) + O(11.5, 32.5, 0.8) + O(40, 35.5, 0.8) + O(36.5, 32.5, 0.8)]]],
  [/shirakawa/i, "sky", [["cream", "M24 14L36 40H12z"], ["brown", "M24 5L43 40h-8L24 17 13 40H5z"], ["brown2", "M24 5l2 4L9.5 40H5z"], ["brown", B(18.5, 30, 11, 1.4) + B(20.5, 33, 7, 7) + B(22, 24, 4, 3.6)], ["gold", B(21.7, 34.3, 1.9, 3) + B(24.4, 34.3, 1.9, 3)]], undefined, "flat"],
  [/shinhotaka ropeway/i, "blue", [...cabin("gold", "navy", "cream")], "swing", "flat"],
  [/hozugawa/i, "green", [["navy", B(13.5, 14, 5, 8) + B(27.5, 14, 5, 8)], ["gold", "M11 14.5l5-4.5 5 4.5zM25 14.5l5-4.5 5 4.5z"], ["brown", "M37 8l5 23", 1.5], ["sand", "M4 19q20 8 40 0-3 11-12 11H16Q7 30 4 19z"], ["sand2", "M7 24.5q17 5 34 0-3 5.5-9 5.5H16q-6 0-9-5.5z"], ["sky", wave(35), 3.2], ["sky2", wave(41), 3.2]], "rock", "flat"],
  [/bamboo/i, "leaf", [["green", many((y) => B(9, y, 7, 10), 6, 17.5, 29) + many((y) => B(20, y, 7, 10), 9, 20.5) + B(20, 32, 7, 7)], ["cream", petal(35, 15, 3, 28, 22, true) + petal(80, 15, 3, 28, 22, true) + petal(125, 15, 3, 28, 22, true)]], undefined, "flat"],
  [/arabica/i, "cream", [["navy", "M12 14h24l-3 27H15zM10 8h28v5H10z"], ["cream", O(24, 27, 5, 6.5)], ["navy", "M25 21q-3 6 0 6t-2 6", 1.8]]],
  [/ice gorge/i, "navy", [["sky", "M7 12h8l-4 17zM16 12h9l-4.5 28zM26 12h7l-3.5 14zM34 12h7l-3.5 21z"], ["sky2", "M11 12h4l-4 17zM20.5 12H25l-4.5 28zM29.5 12H33l-3.5 14zM37.5 12H41l-3.5 21z"], ["cream", "M5 14V10q1-4 6-3 4-4 9-1 5-3 9 0 5-2 8 0 6 0 6 4v4q-3 2-5 0-3 2.5-6 0-3 2-6 0-3 2.5-7 0-3 2-6 0-4 2.5-8 0z"]], undefined, "flat"],
  [/folk village/i, "green", [["sand", O(24, 24, 14), 4], ["sand", flower(8, 17, 1.3)], ["sand", many((a) => petal(a, 19, 2, 24, 24, false, 14), 0, 45, 90, 135, 180, 225, 270, 315)], ["brown", O(24, 24, 3.5)]]],
  [/ice forest/i, "plum", [["sky", "M24 5l10 13H14z"], ["cream", "M24 13l13 14H11z"], ["sky", "M24 22l16 14H8z"], ["cream", B(22, 36, 4, 5)]]],
  [/mantoro/i, "navy", [["grey", roof(24, 19, 16, 9, 3) + O(24, 8, 3) + B(13, 29, 22, 3.5) + B(21, 32, 6, 6) + B(15, 37, 18, 4)], ["gold", B(16.5, 19, 15, 10)], ["red", drop(24, 20.5, 0.26)]]],
  [/rurie/i, "navy", [["blue", many((a) => petal(a, 20, 5.5, 24, 34, true), -76, 76)], ["sky", many((a) => petal(a, 25, 6.5, 24, 36, true), -40, 40)], ["cream", petal(0, 28, 7, 24, 37, true)]], "sway"],
  [/nabana/i, "plum", [["rose", arch(17, 41, 24), 3.6], ["orange", arch(11, 41, 26), 3.6], ["gold", arch(5, 41, 28), 3.6], ["cream", bulbs(17, 24, 41) + bulbs(11, 26, 41)]]],
  [/miyama/i, "navy", [["cream", "M6 40q0-29 18-29t18 29z"], ["orange", "M14.5 40V32a9.5 9.5 0 0 1 19 0v8z"], ["gold", drop(24, 24.5, 0.38)]]],
  [/hakodateyama/i, "sky", [["red", "M10 41L33 8q2-4 5-3 2 2-1 5L15 42z"], ["red2", "M15 42l22-32q1.5-2 1.5-3.5L12.5 41.5z"], ["navy", "M38 41L15 8q-2-4-5-3-2 2 1 5l22 32z"], ["navy2", "M33 42L11 10q-1.5-2-1.5-3.5l26 35z"], ["gold", "M18.5 27l4.5 3M29.5 27L25 30", 2.2], ["cream", O(8, 20, 1) + O(41, 24, 1) + O(24, 8, 1) + O(24, 40, 1)]], undefined, "flat"],
  [/biwako valley/i, "blue", [["cream", "M6 30L20 10l7 9 4-5 11 16z"], ["cream2", "M20 10l7 9-2.5 3.5L28 30h-9l3-9zM31 14l11 16h-9l-1-8z"], ["sky", wave(36), 3.2], ["sky2", wave(41.5), 3.2]], undefined, "flat"],
  [/winter openings/i, "brown", [["gold", B(19, 8, 10, 32)], ["gold2", "M24 40V26M24 32l-3-3M24 29l3-3", 1.2], ["cream", B(6, 8, 13, 32) + B(29, 8, 13, 32)], ["leaf", O(10, 17, 3, 1.8) + O(14.5, 14, 3, 1.8) + O(34, 14, 3, 1.8) + O(38.5, 17, 3, 1.8)], ["brown", "M12 33V20l-2-3M12 23l2.5-8M36 33V20l2-3M36 23l-2.5-8", 0.9], ["red", O(16.5, 27, 1.5) + O(31.5, 27, 1.5)], ["brown2", B(4, 5.5, 40, 2.6) + B(4, 40, 40, 2.6)]]],
  [/strawberr/i, "pink", [["red", "M8 19q2-8 16-6 14-2 16 6 1 13-16 23Q7 32 8 19z"], ["green", flower(5, 11, 3, 24, 12, true)], ["cream", O(17, 24, 1.4) + O(24, 27, 1.4) + O(31, 24, 1.4) + O(20.5, 32, 1.4) + O(27.5, 32, 1.4)]]],
  [/snowshoe/i, "blue", [["cream", flake(18.5), 2.3], ["sky", O(24, 24, 2.8)]]],
  [/mirai tower/i, "navy", [["cream", "M22.5 13h3L35 41h-6l-2-7h-6l-2 7h-6z"], ["navy", "M22.3 18l3.8 4M25.7 18l-3.8 4M19.5 32l3-2.5M28.5 32l-3-2.5", 0.9], ["blue", B(18, 23, 12, 4.5)], ["sky", many((x) => B(x, 24.3, 1.8, 1.8), 19.3, 23.1, 26.9)], ["gold", star(5, 6.5, 2.8, 24, 9)]]],
  [/washi/i, "brown", [["gold", O(24, 24, 17)], ["orange", many((a) => petal(a, 17, 4.5, 24, 24, true), 0, 72, 144, 216, 288)], ["cream", O(24, 24, 4)]]],
  [/gion/i, "rose", [["cream", "M24 40L5 19Q24 3 43 19z"], ["red", O(24, 20, 5.5)], ["rose", "M24 40L12.5 14M24 40L35.5 14", 1.7], ["gold", O(24, 38, 3)]], "sway"],
  [/ryozen/i, "orange", [["gold", O(24, 25, 13)], ["navy", torii(24, 9, 1)]]],
  [/hiei|enryaku/i, "navy", [["orange", FLAME], ["gold", drop(24, 21, 0.55)], ["cream", B(10, 39, 28, 3)]]],
  [/amanohashidate/i, "sky", [["blue", O(24, 24, 18)], ["blue2", crescent(24, 24, 18)], ["sand", "M34 9Q36 20 24 24T14 39", 8], ["green", "M34 9Q36 20 24 24T14 39", 4], ["leaf", O(33.8, 12, 1.3) + O(32, 18, 1.3) + O(27, 22, 1.3) + O(21, 25, 1.3) + O(16.5, 30, 1.3) + O(14.5, 36, 1.3)], ["cream", "M12 18h5M31 31h5", 1.4]], undefined, "flat"],
  [/ikoma|hozanji/i, "green", [["cream", "M4 41L44 25", 2.8], ["pink", "M10 21l-1-8 6 5.5zM27 14l5-6 2 8zM9 20l25-10 6 14-25 10z"], ["pink2", "M13.5 30.5l25-10 1.5 3.5-25 10z"], ["navy", "M14 21.5l6-2.4 2.4 5.6-6 2.4zM25 17l6-2.4 2.4 5.6-6 2.4z"], ["sky", "M15.5 22.2l3-1.2.8 1.9-3 1.2zM26.5 17.7l3-1.2.8 1.9-3 1.2z"], ["navy", O(18.5, 34, 2.2) + O(36.5, 27, 2.2)]], "slide", "flat"],
  [/byodo-?in|\buji\b/i, "sand", [["green", O(24, 21, 16, 6)], ["leaf", O(24, 21, 12.5, 3.8)], ["brown", "M8 21q0 6 16 6t16-6q0 14-10 17v3H18v-3Q8 35 8 21z"]]],
  [/b-lab/i, "rose", [["brown", "M8 17q0-9 9-9h14q9 0 9 9 0 4-3 6v17H11V23q-3-2-3-6z"], ["sand", "M12 17q0-5 5-5h14q5 0 5 5 0 3-3 4v15H15V21q-3-1-3-4z"], ["gold", "M24 19l7 5-7 5-7-5z"]]],
  [/yakiniku/i, "navy", [["red", FLAME], ["gold", drop(24, 21, 0.55)], ["cream", "M7 41h34M7 35h34", 2.6]]],
  [/disaster/i, "teal", [["gold", "M7.5 29a16.5 17 0 0 1 33 0z"], ["gold2", "M20 29V13.5q4-3 8 0V29zM12 29q0-7 4-11.5V29zM36 29q0-7-4-11.5V29z"], ["gold", "M3.5 30q0-2 2-2h37q2 0 2 2 0 5-7 5h-27q-7 0-7-5z"], ["green", O(24, 25, 4.7)], ["cream", B(23, 22, 2, 6) + B(21, 24, 6, 2)], ["brown", "M11 35q2 7 13 7t13-7", 1.5]]],
  [/minoh/i, "gold", [["red", many((a) => petal(a, a === 0 ? 23 : Math.abs(a) < 50 ? 21 : Math.abs(a) < 90 ? 18 : 12, 3.6, 24, 29, true), 0, -42, 42, -80, 80, -122, 122)], ["red", "M24 28v13", 2]], "sway"],
  [/takayama jinya/i, "sand", [["navy", B(7, 12, 10.7, 26) + B(18.7, 12, 10.6, 26) + B(30.3, 12, 10.7, 26)], ["brown", B(4, 8, 40, 4)], ["cream", O(24, 24, 7.5)], ["navy", flower(3, 7, 3.2)]]],
  [/9-spot|takayama/i, "cream", [["red", petal(-58, 23, 4, 24, 28) + petal(58, 23, 4, 24, 28) + petal(-153, 20, 4.4, 24, 25) + petal(153, 20, 4.4, 24, 25) + O(24, 28, 7, 8)], ["navy", "M17.5 22h13l2.5 9.5q-9 4.5-18 0z"], ["gold", "M24 25l3.5 3.5L24 32l-3.5-3.5z"], ["red", O(24, 14, 9)], ["navy", "M15 13.5a9 9 0 0 1 18 0q-9-5.5-18 0z"], ["navy", petal(110, 7, 1.9, 31.5, 11, true) + petal(70, 7, 1.9, 31.5, 11, true)], ["cream", O(19.5, 9.5, 0.7) + O(24, 8.5, 0.7) + O(28.5, 9.5, 0.7)]]],
  [/godaimatsu/i, "brown", [["sand", "M4 42V25a20 20 0 0 1 40 0v17z"], ["orange", "M9 42V26a15 15 0 0 1 30 0v16z"], ["gold", "M14 42q0-15 10-15t10 15z"], ["sand", "M10 19h6l-2.6 11zM15.5 13h7l-3.4 13zM22 9h7l-3.3 21zM28.5 12h6l-2.5 12zM33 18h6l-2.3 13z"], ["sand2", "M9 42l3.5-8 3 8zM32.5 42l3.3-10 3.7 10z"], ["red", drop(24, 32, 0.33)], ["cream", drop(24, 36, 0.16)]]],
  [/nijo castle/i, "navy", [["gold", "M4 30Q13 26 16 17q4-8 8-10 4 2 8 10 3 9 12 13-9 3-15-2-3-4-5-10-2 6-5 10-6 5-15 2z"], ["navy", "M8.5 29.7Q16 27 18.5 18.5q2.5-6 5.5-8.5 3 2.5 5.5 8.5 2.5 8.5 10 11.2", 1.1], ["cream", flower(8, 7, 2.1, 24, 34)], ["gold", O(24, 34, 2)]]],
  [/kiyomizu/i, "pink", [["red", roof(24, 17, 19, 10, 9)], ["brown", B(5, 19, 38, 3.6) + many((x) => B(x, 22, 3.2, 19), 8, 17.6, 27.2, 36.8) + B(8, 30, 32, 2.8)]]],

  [/atsuta/i, "cream", [["red", O(24, 24, 18)], ["cream", "M21.3 27V13L24 8.5l2.7 4.5v14z"], ["cream2", "M24 8.5l2.7 4.5v14H24z"], ["gold", B(16, 27, 16, 3)], ["navy", B(22.3, 30, 3.4, 8.5)], ["gold", "M22.3 32.5l3.4 2M22.3 35.5l3.4 2", 0.9]], undefined, "flat"],
  [/tokugawa art/i, "plum", [["cream", "M9 30Q9 13 24 13t15 17zM4 40l5-9h30l5 9-9-1-3-4H16l-3 4z"], ["cream2", "M16.5 17q-2 6-2 12.5M31.5 17q2 6 2 12.5M8 35h6M34 35h6", 1.1], ["gold", "M24 26Q11 24 9 5q6 10 15 11Q33 15 39 5q-2 19-15 21z"], ["red", O(24, 21, 3.2)]]],
  [/port of nagoya|nagoya.*aquarium/i, "sky", [["navy", "M21 37q2-7 1-12Q8 24 5 8q12 1 19 9 7-8 19-9-3 16-17 17-1 5 1 12z"], ["blue", wave(39), 3.6]], "rock"],
  [/toyota/i, "teal", [["cream", star(8, 18, 13.5, 24, 24, 0.16)], ["teal", O(24, 24, 7.5)], ["gold", O(24, 24, 4)]]],
  [/inuyama/i, "leaf", [...castle("cream", "navy", "navy"), ["green", "M4 42q8-8 20-8t20 8z"]]],
  [/yabaton/i, "gold", [["cream", O(24, 24, 18.5)], ["cream2", O(24, 24, 14.5), 1], ["leaf", O(34, 17, 4.5) + O(31, 13.5, 4) + O(36, 21, 3.5)], ["green", "M29 14q3 1 4 4M33 17q2 1.5 2.5 4", 0.9], ["brown", "M9 27q0-9 10-10.5T34 22q4 6-1 10.5T18 37 9 27z"], ["brown2", "M9 27q5 5 13 5t13-6q1 4-2 6.5-5 4.5-15 4.5-8-2-9-10z"], ["cream", "M15.5 17.5l1.5 18.5M22 16.5l1.5 20.5M28.5 18l1.5 17", 1.3], ["orange", "M12 22q3-1.5 4 1t4 0 4 1 4-1 4 2", 1.5]], undefined, "flat"],
  [/noritake/i, "navy", [["cream", O(24, 24, 18)], ["blue", O(24, 24, 14.5), 1.8], ["blue", flower(6, 10.5, 3.6)], ["gold", O(24, 24, 2.8)]]],
  [/tokugawaen|tokugawa garden/i, "green", [["rose", flower(7, 18, 7)], ["pink", flower(7, 12, 5, 24, 24, false, 0, 25.7)], ["gold", O(24, 24, 3.8)]]],
  [/osu kannon/i, "red", [["pink", many((a) => petal(a, 20, 5, 24, 35, true), -78, 78)], ["cream", many((a) => petal(a, 24, 6, 24, 36, true), -42, 42)], ["pink", petal(0, 27, 6.5, 24, 37, true)], ["gold", "M12 40h24", 2.8]], "sway"],
  [/maglev|railway park/i, "navy", [["cream", "M4 14h10q18 1 30 18 0 3-4 3H4z"], ["blue", "M4 27h34l6 5q0 3-4 3H4z"], ["blue2", "M4 32h40q0 3-4 3H4z"], ["navy", many((x) => `M${x} 18.5h3.2v4.2h-3.2z`, 6.5, 11.7) + "M20 18.5q7 2 11 6.5H20z"], ["gold", "M4 40h40", 2.6]], "slide", "flat"],
  [/yamamotoya/i, "red", [["cream", STEAM, 2.8], ["cream", O(24, 25, 15, 6)], ["leaf", O(14.5, 24, 2.2, 1.5) + O(33.5, 24, 2.2, 1.5) + O(31, 21.5, 1.9, 1.2)], ["gold", O(24, 23, 5, 3.8)], ["gold2", O(24, 23.2, 2.8, 2)], ["brown", "M4 25h40v4h-3q-1 12-12 12H19Q8 41 7 29H4z"], ["brown2", "M8.3 34.5h31.4Q37 41 29 41H19q-8 0-10.7-6.5z"]], undefined, "flat"],

  [/todai-?ji/i, "green", [["gold", O(24, 20, 14)], ["gold2", O(24, 20, 11.5), 0.9], ["brown", O(24, 19, 6.5, 7.5) + O(24, 11.5, 3.4) + B(16.5, 17, 2, 6) + B(29.5, 17, 2, 6) + "M8 41q0-14 16-14t16 14z"], ["sand", "M20 19q1.4 1.2 2.8 0M25.2 19q1.4 1.2 2.8 0M22.5 23.3q1.5.9 3 0", 0.9], ["gold", O(24, 15.8, 0.9)], ["sand2", "M13 41q3-9 17-12.5M19 41q3-6 13-9", 1]]],
  [/nara park/i, "leaf", [["brown", "M20 21Q12 17 12 6M13 14q-5 0-6-5M28 21q8-4 8-15M35 14q5 0 6-5", 3], ["brown", petal(-72, 14, 3.2, 20, 26, true) + petal(72, 14, 3.2, 28, 26, true)], ["brown", "M24 41q-8-4-8-15 0-7 8-7t8 7q0 11-8 15z"], ["cream", O(24, 36.5, 3)]]],
  [/kasuga taisha/i, "cream", [["plum", many((x) => O(x, 14, 3.6), 12, 20, 28, 36) + many((x) => O(x, 21, 3.6), 16, 24, 32) + many((x) => O(x, 28, 3.4), 20, 28) + O(24, 34.5, 3.2) + O(24, 40, 2.2)], ["green", petal(-62, 18, 3, 24, 11, true) + petal(62, 18, 3, 24, 11, true)]]],
  [/kofuku/i, "orange", [...pagoda(24, 41, 5, 16.5, 6.4, "cream", "brown")]],
  [/horyu/i, "sand", [["orange", "M12 14h24q7 2 7 11 0 15-19 15T5 25q0-9 7-11z"], ["green", many((a) => petal(a, 13, 3.6, 24, 15, true), 78, 128, 180, -78, -128)], ["brown", "M24 14V7", 3.4]]],
  [/yakushi/i, "teal", [...pagoda(14, 41, 3, 10, 9, "cream", "red"), ...pagoda(34, 41, 3, 10, 9, "gold", "red")], undefined, "flat"],
  [/toshodai/i, "cream", [["green", roof(24, 21, 20, 12, 11)], ["red", many((x) => B(x, 23, 3.6, 14), 8, 17.4, 27, 36.4) + B(5, 38, 38, 3)]]],
  [/heijo|suzaku/i, "gold", [["red", many((a) => petal(a, 22, 3.4, 24, 25, true), -48, -72, -96, 48, 72, 96) + many((a) => petal(a, 18, 2.8, 24, 24, true), 158, 180, 202)], ["red", O(24, 23, 4.5, 7) + O(24, 12, 3.4, 4) + petal(0, 7, 1.5, 24, 11, true)], ["cream", O(24, 23, 2)]], "sway"],
  [/isuien/i, "teal", [["sky", O(24, 24, 19, 17), 1.4], ["sky2", O(24, 24, 14.5, 13), 1.2], ["cream", "M31 11q5 5 1 13-3 5-8 8-2 1.5-2.5 4l4 3.5q-4 1-6-1.5-3 2.5-6.5 1 2-1.5 3-4.5-2-9 3-15.5Q25 11 31 11z"], ["cream", petal(118, 7, 2.3, 31, 22, true) + petal(-95, 7, 2.3, 19, 20, true)], ["orange", "M31 11q3 3 3.2 7-4 1.5-7.2-.5T24.5 13q3-2 6.5-2zM19.5 21q4 .5 6 4t-2 7.5q-2.5-1-4.5-4t.5-7.5z"], ["navy", O(28.5, 13.5, 0.8) + O(32.3, 15.5, 0.8)], ["leaf", O(9.5, 12, 4) + O(39, 38, 3.5)], ["teal", "M9.5 12l4.5-1.5M39 38l3.5 2", 1.2]], undefined, "flat"],
  [/nakatanido|mochi/i, "sand", [["brown2", "M29 19L43 6", 3], ["brown", "M17 11.5L23.5 5 37 18.5 30.5 25z"], ["brown2", "M30 11.8l7 6.7-6.5 6.5-3-3z"], ["leaf", "M10 27q1-6 8-5.5 4-3.5 9 0 9-1.5 11 5.5z"], ["green", "M12 27q6-3.5 12-1t12 1z"], ["brown", "M7 27h34l-2 12q-.4 3-3.4 3H12.4q-3 0-3.4-3z"], ["brown2", "M8 32.5h32l-1 6.5q-.4 3-3.4 3H12.4q-3 0-3.4-3z"], ["gold", B(8.3, 30.5, 31.4, 2)]], undefined, "flat"],

  [/tsutenkaku/i, "plum", [["cream", "M20 21h8l7 20h-6q-1-7-5-7t-5 7h-6z" + B(22.8, 4, 2.4, 8)], ["gold", "M14 11h20l2 5-3 4H15l-3-4z"], ["plum", many((x) => B(x, 13.5, 3, 2.6), 16, 20.3, 24.7, 29)], ["red", B(17, 26, 14, 3)], ["plum", "M21.5 22.5l5 2.5M26.5 22.5l-5 2.5", 0.9]]],
  [/umeda sky/i, "orange", [["cream", "M17 37L31 24M31 37L17 24", 2.2], ["navy", B(7, 7, 11, 34) + B(30, 7, 11, 34) + B(7, 7, 34, 13)], ["sky", many((y) => B(9.5, y, 6, 1.2) + B(32.5, y, 6, 1.2), 23, 26.5, 30, 33.5, 37)], ["gold", O(24, 13.5, 4.3)], ["navy", O(24, 13.5, 2.5)]]],
  [/sumiyoshi/i, "teal", [["red2", "M14 41V24M20 41V18.5M28 41V18.5M34 41V24M14 32h20M10.5 36.5h27", 1.9], ["red", "M4 35Q24 1.5 44 35", 4.2], ["red", "M4 27V34M10.5 18.5v7M17 11.5v7M24 9v7M31 11.5v7M37.5 18.5v7M44 27v7", 1.7], ["red", "M4 27Q24-6 44 27", 1.7], ["gold", O(4, 26.5, 1.5) + O(44, 26.5, 1.5)], ["sky", wave(41.5), 2.8]], undefined, "flat"],
  [/kaiyukan|osaka aquarium/i, "blue", [["navy2", "M20 34q2 7 9 8-2-4-1-9zM24 13q2-6 8-7-1 4 1 9z"], ["navy", "M4 24Q8 12 22 13t17 9l5-7v18l-5-6Q32 36 20 35T4 24z"], ["sky", "M5.5 26.5Q14 31 30 30.5 25 35.5 19 35 10 34 5.5 26.5z"], ["cream", O(17, 17.5, 1.3) + O(22, 20, 1.3) + O(23.5, 16, 1.3) + O(28.5, 18.5, 1.3) + O(28, 23.5, 1.3) + O(33, 22, 1.3) + O(18, 23.5, 1.3)], ["cream", O(10.5, 22, 1.5)], ["navy", O(10.3, 22, 0.8)]], "rock", "flat"],

  [/wada house/i, "orange", [["brown", "M24 6L43 28H5z" + B(10, 28, 28, 12)], ["gold", B(14, 31, 8.5, 9) + B(25.5, 31, 8.5, 9)], ["sand", "M24 14l8 9.5H16z"]]],
  [/kappa bridge|kamikochi/i, "sky", [["navy", "M7 29L20 10l6 8 4-5 11 16z"], ["brown", "M4 37q20-7 40 0", 4], ["brown", B(8.5, 23, 3.6, 18) + B(35.9, 23, 3.6, 18)], ["brown", "M10 25q14 12 28 0", 2]]],
  [/sakurayama/i, "rose", [["cream", flower(5, 18.5, 8.5)], ["rose", many((a) => petal(a, 22, 2.6, 24, 24, true, 14.5), 0, 72, 144, 216, 288)], ["pink", flower(5, 10, 1.6)], ["gold", many((a) => O(n1(24 + Math.sin((a * Math.PI) / 180) * 9), n1(24 - Math.cos((a * Math.PI) / 180) * 9), 1), 36, 108, 180, 252, 324) + O(24, 24, 2.6)]]],
  [/miyagawa/i, "sky", [["red", "M24 16q-5-4-11-1-7 5-4 15 4 11 11 11 2 0 4-1 2 1 4 1 7 0 11-11 3-10-4-15-6-3-11 1z"], ["pink", "M13 20q-2 3-1.2 7", 1.8], ["brown", "M24 16q0-5 2-8", 2.6], ["green", petal(65, 12, 3.2, 26, 12, true)], ["leaf", "M27.5 11.5l7-3.2", 0.9]]],
  [/sanmachi/i, "sand", [["brown", roof(24, 14, 19, 7, 10) + B(23, 13, 2, 7)], ["green", O(24, 29, 12)], ["leaf", many((a) => petal(a, 9, 1.3, 24, 29, true, 3), 0, 45, 90, 135, 180, 225, 270, 315)]]],
  [/kokubunji/i, "green", [["gold", "M24 33Q8 34 4 19 11 6 22.5 9L24 19 25.5 9Q37 6 44 19 40 34 24 33z"], ["gold2", "M23 30L9 19M23 30L13.5 13.5M23.5 29L19.5 13M25 30l14-11M25 30l9.5-16.5M24.5 29l4-16", 0.9], ["gold", "M24 31q0 6 4 10", 2.8]]],
  [/nakabashi/i, "leaf", [["red", "M3 32Q24 17 45 32v6Q24 24 3 38z"], ["red", "M4 23Q24 8 44 23M10 20v11M19.5 16v10M28.5 16v10M38 20v11", 3]]],

  // Korea
  [/gyeongbok|hanok/i, "sky", [["navy", "M3 20q9-1 13-11h16q4 10 13 11l-2 5H5z"], ["red", B(9, 27, 5, 13) + B(34, 27, 5, 13)], ["green", B(9, 26, 30, 4)], ["gold", "M18 40v-4a6 6 0 0 1 12 0v4z"]]],
  [/myeongdong/i, "pink", [["navy", B(16, 27, 16, 14)], ["gold", B(18, 20, 12, 7)], ["rose", "M20 20V11l8-5v14z"]]],
  [/n seoul tower|namsan/i, "plum", [["leaf", "M4 42q20-16 40 0z"], ["green", peak(12, 27, 4.5, 38) + peak(36, 27, 4.5, 38) + peak(17, 29, 3.5, 37) + peak(31, 29, 3.5, 37)], ["cream", "M22.3 17h3.4l1.8 20h-7z"], ["cream", "M13.5 18.5q0-1.5 1.5-1.5h18q1.5 0 1.5 1.5L31 24H17z" + B(17.5, 13, 13, 4)], ["navy", B(16, 18.8, 16, 1.9) + B(19, 14.3, 10, 1.3)], ["cream", B(21.5, 9.5, 5, 3.5)], ["red", B(23.2, 3, 1.6, 7)]]],
  [/seongsu/i, "red", cup("cream", "brown"), undefined, "flat"],
  [/capsule|haeundae/i, "sky", [["navy", "M3 33.5h42", 2.4], ["navy", "M13 34v6M35 34v6", 2.4], ["red", "M7 29V17q0-9 9-9h16q9 0 9 9v12q0 2.5-2.5 2.5h-29Q7 31.5 7 29z"], ["gold", B(7, 24.5, 34, 2)], ["navy", "M11 22v-4.5q0-5.5 5.5-5.5h15q5.5 0 5.5 5.5V22z"], ["sky", "M12.5 20.5v-3q0-4 4-4h6.3v7zM25.2 13.5h6.3q4 0 4 4v3H25.2z"], ["cream", O(12.5, 28.7, 1.2) + O(35.5, 28.7, 1.2)], ["blue", wave(42.5), 2.4]]],
  [/gamcheon/i, "navy", [["gold", B(7, 28, 11, 13)], ["pink", B(18.5, 22, 11, 19)], ["teal", B(30, 28, 11, 13)], ["orange", B(7, 17, 11, 10.5)], ["sky", B(18.5, 9, 11, 12.5)], ["cream", B(30, 15, 11, 12.5)], ["gold2", B(6, 28, 13, 1.6)], ["pink2", B(17.5, 22, 13, 1.6)], ["leaf", B(29, 28, 13, 1.6)], ["orange2", B(6, 17, 13, 1.6)], ["sky2", B(17.5, 9, 13, 1.6)], ["red", B(29, 15, 13, 1.6)], ["navy", many((x) => B(x, 21, 2.4, 3), 9.5, 13.5) + many((x) => B(x, 13.5, 2.4, 3), 21, 25) + many((x) => B(x, 19.5, 2.4, 3), 32.5, 36.5) + B(9.5, 32, 2.4, 3) + B(13, 35, 3, 6) + many((x) => B(x, 26.5, 2.4, 3), 21, 25) + B(22.5, 35, 3, 6) + B(36.5, 32, 2.4, 3) + B(32, 35, 3, 6)]], undefined, "flat"],

  // Taiwan
  [/taipei 101/i, "rose", [["cream", "M23.3 3h1.4l.8 6h-3z" + B(21, 8.5, 6, 2) + many((y) => `M16.5 ${y}h15l-2.3 4.3H18.8z`, 10.5, 14.9, 19.3, 23.7, 28.1, 32.5) + "M15.5 36.8h17l2.5 5.2H13z"], ["cream2", many((y) => `M17.3 ${y}h13.4`, 11.9, 16.3, 20.7, 25.1, 29.5, 33.9), 0.8], ["gold", O(24, 31.5, 1.9)]]],
  [/raohe/i, "navy", [["gold", "M6 30Q6 10 24 10t18 20q0 8-8 8H14q-8 0-8-8z"], ["brown", O(24, 13.5, 4, 2)], ["cream", many((x) => O(x, 20, 1.5), 15, 24, 33) + many((x) => O(x, 27, 1.5), 11, 19.5, 28.5, 37)]]],
  [/jiufen|shifen/i, "navy", [["orange", "M10 13q14-10 28 0l-4 24H14z"], ["gold", drop(24, 17, 0.6)], ["red", O(24, 37, 10, 2.6)]], "swing"],
  [/ximending/i, "plum", [["rose", star(5, 18, 8, 24, 25), 3], ["gold", star(5, 9.5, 4.2, 24, 25)]], "swing"],

  // Thailand
  [/wat arun|grand palace/i, "orange", [["cream", "M24 4q1.5 12 5 18 3 5 3 9h4v9H12v-9h4q0-4 3-9 3.5-6 5-18zM8 24q1 6 3 9v7H5v-7q2-3 3-9zM40 24q1 6 3 9v7h-6v-7q2-3 3-9z"], ["red", B(16, 29, 16, 2.4) + "M21 40v-4a3 3 0 0 1 6 0v4z"]]],
  [/jodd fairs/i, "plum", [["cream", "M3 9q10.5 7 21 0 10.5 7 21 0", 0.9], ["gold", O(8, 12.3, 1.5) + O(13.5, 13.5, 1.5) + O(19, 12.3, 1.5) + O(29, 12.3, 1.5) + O(34.5, 13.5, 1.5) + O(40, 12.3, 1.5)], ["cream", B(6, 30, 15, 11) + B(27, 30, 15, 11)], ["red", "M13.5 17L24 30H3zM34.5 17L45 30H24z"], ["cream", "M13.5 17l3.5 13h-7zM34.5 17L38 30h-7z"], ["gold", many((x) => `M${x} 30h3.5a1.75 1.75 0 0 1-3.5 0z`, 3, 6.5, 10, 13.5, 17, 20.5, 24, 27.5, 31, 34.5, 38, 41.5)], ["red2", B(6, 36, 15, 1.5) + B(27, 36, 15, 1.5)], ["orange", many((x) => O(x, 35, 1.3), 9, 13.5, 18, 30, 34.5, 39)]], undefined, "flat"],
  [/platinum/i, "teal", [["cream", "M17 8q7 6 14 0l12 7-4 10-5-2v18H14V23l-5 2-4-10z"], ["gold", star(5, 6, 2.6, 24, 26)]]],

  // Singapore and Hong Kong
  [/gardens by the bay/i, "plum", [["leaf", "M22 41q1-14-9-23l22 0q-10 9-9 23z"], ["rose", many((a) => petal(a, 19, 2.6, 24, 22, true), -66, -33, 0, 33, 66)], ["gold", O(24, 20, 3)]]],
  [/maxwell|chicken rice/i, "green", [["cream2", O(24, 34, 20.5, 7)], ["cream", O(24, 33, 20.5, 7)], ["cream2", O(24, 32.5, 16, 5)], ["gold", "M7.5 31a9.5 10.5 0 0 1 19 0q-9.5 4-19 0z"], ["gold2", "M20 21.5q6.5 3 6.5 9.5-3.5 1.6-7 1.8 3.5-5.5.5-11.3z"], ["orange", "M24 32q-1-8 3-9.5 2.5 0 2.5 9.5zM29 32q-.5-8 3-9 2.5.5 2 9zM33.7 31.5q0-6.5 3-7.2 2.3.7 1.3 7z"], ["sand", "M25.3 32q-.5-6 2-7.5 1 1 .8 7.5zM30.2 32q0-6 2-7 .9 1 .6 7zM34.8 31.5q.2-5 1.8-5.5.6 1 .2 5.5z"], ["leaf", O(14, 34.5, 2.6, 1.6) + O(19.5, 35.5, 2.6, 1.6)], ["red", O(36, 12, 5, 2.6) + "M31 12h10q0 5-5 5t-5-5z"], ["orange", O(36, 11.8, 3.7, 1.6)]], undefined, "flat"],
  [/jewel|rain vortex/i, "green", [["sky", "M4 29Q5 9 24 9t20 20z"], ["cream", "M12 28.5Q14 14 21 10.5M36 28.5Q34 14 27 10.5M5.5 21q18.5-6 37 0", 0.9], ["blue", O(24, 11, 5.5, 2)], ["cream", "M20.5 11h7q-1 10 1.5 26h-10q2.5-16 1.5-26z"], ["sky", "M22.7 13q0 12-1 23M25.3 13q0 12 1 23", 0.9], ["leaf", O(8, 34, 5) + O(14, 37, 4.5) + O(40, 34, 5) + O(34, 37, 4.5)], ["blue", O(24, 39, 13, 3.5)], ["sky", O(24, 38.6, 8, 1.9)]]],
  [/victoria peak|peak tram/i, "green", [["cream", "M3 43L45 23", 2.8], ["red", "M8 24L35 9l7 13-27 14z"], ["red2", "M12.5 31.8L40 18l2 4-27 14z"], ["cream", "M12.5 25.2l6-3.3 2.6 4.7-6 3.3zM20.8 20.6l6-3.3 2.6 4.7-6 3.3zM29.1 16l5-2.8 2.6 4.7-5 2.8z"], ["navy", O(18.5, 34.8, 2.2) + O(37, 25.3, 2.2)]], "slide", "flat"],
  [/dim ?sum/i, "red", [["cream", "M24 7q3 5 9 8 6 4 5 10H10q-1-6 5-10 6-3 9-8z"], ["cream2", "M24 11v7M19 15l-1.5 7M29 15l1.5 7M15 18l-2 5M33 18l2 5", 1.2], ["gold", B(6, 25.5, 36, 7) + B(6, 34, 36, 7)], ["brown", B(6, 28.2, 36, 1.2) + B(6, 36.7, 36, 1.2)], ["gold2", B(22, 25.5, 4, 7) + B(22, 34, 4, 7)]]],

  // Philippines
  [/el nido island|big lagoon/i, "teal", [["gold", "M25 6q13 10 13 21H25z"], ["cream", "M22 10v17H11q1-9 11-17zM5 30h38q-4 8-11 8H16q-7 0-11-8z"], ["orange", "M9 42h30", 2.4]], "rock"],
  [/las cabanas/i, "orange", [["gold", O(24, 24, 17)], ["navy", TREE, 3.6], ["navy", FRONDS]], undefined, "flat"],
  [/cloud 9|surf/i, "sky", [["blue", "M4 40V29Q5 8 26 8q14 1 16 14-7-8-14-4-6 5-1 12 5 5 17 4v6z"], ["cream", "M10 29q1-14 15-15", 3]], undefined, "flat"],

  // Anywhere
  [/coffee|\bcaf[eé]\b/i, "brown", cup("cream", "sand"), undefined, "flat"],
  [/ramen|noodle/i, "gold", bowl("red", ["cream", O(24, 26, 15, 6)], ["brown", "M27 22L36 5M33 23L43 8", 2.6]), undefined, "flat"],
  [/sushi/i, "navy", sushi, undefined, "flat"],
  [/night market|market/i, "plum", awning("red", "cream")],
  [/eiffel/i, "pink", [["navy", "M23.2 4h1.6l1 9q1 10.5 4.2 18l5.5 12h-7.7q-.3-6.5-3.8-6.5T20.2 43h-7.7L18 31q3.2-7.5 4.2-18z"], ["pink", B(20, 21, 8, 1.5) + B(16, 31, 16, 1.7)]]],
  [/cathedral|basilica|\bchurch|notre.dame|duomo|\babbey|chapel|igreja|iglesia|[eé]glise|sagrada|of christ|our lady/i, "navy", [["gold", B(23.3, 3, 1.4, 8) + B(21.3, 5.2, 5.4, 1.4)], ["cream", "M24 10L34 23v19H14V23z" + B(6, 26, 36, 16)], ["red", "M24 9l11.5 14.5h-4L24 14l-7.5 9.5h-4z"], ["rose", O(24, 24.5, 3.6)], ["gold", star(6, 3, 1.2, 24, 24.5)], ["brown", "M20 42v-6.5a4 4 0 0 1 8 0V42z"], ["navy", many((x) => `M${x} 37v-4a1.7 1.7 0 0 1 3.4 0v4z`, 8.3, 36.3)]]],
  [/mosque|masjid|hagia sophia/i, "teal", [["cream", B(6, 14, 4, 28) + B(38, 14, 4, 28) + B(12, 30, 24, 12)], ["gold", "M24 9q1 4.5 6 8 5 3.8 5 8 0 3-2 5H15q-2-2-2-5 0-4.2 5-8 5-3.5 6-8zM8 5l3 9H5zM40 5l3 9h-6z"], ["teal", "M20.5 42v-5.5q0-3 3.5-5 3.5 2 3.5 5V42z"]]],
  [/bridge|\bponte?\b|puente/i, "sky", [["red", B(12, 9, 3.2, 29) + B(32.8, 9, 3.2, 29) + B(2, 29, 44, 3)], ["red", "M2 27Q9.5 23 13.6 11 24 38 34.4 11 38.5 23 46 27", 1.5], ["blue", wave(38), 2]]],
  [/arc de |triumphal|\barch\b|\bgate\b/i, "blue", [["cream", B(9, 12, 30, 30)], ["cream2", B(9, 18.5, 30, 1.5)], ["sand", B(7, 8, 34, 4.5)], ["blue", "M17.5 42V29a6.5 6.5 0 0 1 13 0v13z"]]],
  [/castle|\bfort(ress)?\b|citadel|alc[aá]zar|castelo|ch[aâ]teau/i, "leaf", [["red", "M24.5 3l8 3-8 3z"], ["brown", B(23.4, 3, 1.3, 12)], ["cream", "M16 14h4v3h2.5v-3h3v3H28v-3h4v28H16z"], ["cream2", "M6 22h3.5v3H12v-3h4v20H6zM32 22h4v3h2.5v-3H42v20H32z"], ["brown", "M20.5 42v-6a3.5 3.5 0 0 1 7 0v6z"], ["navy", B(23, 21, 2, 5) + B(10, 30, 2, 4) + B(36, 30, 2, 4)]]],
  [/museum|mus[eé]e|museo|museu\b|galler(y|ia)|louvre|pantheon|parthenon|acropolis/i, "orange", [["cream", "M24 8l19 10.5H5z" + B(6, 19.5, 36, 3) + many((x) => B(x, 23.5, 4.5, 13), 8.5, 17.3, 26.2, 35)], ["sand", B(6, 37, 36, 2.5) + B(4, 39.5, 40, 3)], ["orange", O(24, 14.5, 2)]]],
  [/palace|palais|pal[aá]cio|palazzo|opera|parliament|capitol/i, "plum", [["cream", B(6, 25, 36, 17)], ["cream2", B(6, 25, 36, 1.8)], ["gold", "M15 24.5a9 10 0 0 1 18 0z" + B(23.3, 7, 1.4, 8) + O(24, 7, 1.7)], ["plum", many((x) => `M${x} 38v-6a1.8 1.8 0 0 1 3.6 0v6z`, 9, 15, 29.4, 35.4) + "M21 42v-8a3 3 0 0 1 6 0v8z"]]],
  [/\btower\b|\btorre\b/i, "gold", [["red", B(23.2, 3, 1.6, 9) + "M21.8 12h4.4l1 8h-6.4zM20.5 25h7l4.5 17.5h-4.5L24 32l-3.5 10.5H16z"], ["cream", "M16 19.5h16l-2 5.5H18z"], ["navy", B(18, 21.3, 12, 1.7)]]],
  [/shrine|\bjinja|taisha/i, "green", [["red", torii(24, 9, 1)], ["navy", ridge(24, 9, 1), 1.8]]],
  [/temple|pagoda/i, "gold", pagoda(24, 42, 3, 17, 11, "red", "cream")],
  [/beach|\bplaya|\bpraia|\bplage\b/i, "orange", [["gold", O(24, 24, 17)], ["navy", TREE, 3.6], ["navy", FRONDS]], undefined, "flat"],
  [/square|\bplaza|pra[cç]a|piazza|place de |fountain/i, "teal", [["sky", "M24 24V9M24 11q-7-5-9 9M24 11q7-5 9 9", 2.2], ["cream", "M12 23h24q-1.5 6-9 6.5V36h-6v-6.5q-7.5-.5-9-6.5z" + B(7, 35, 34, 6.5)], ["cream2", B(5, 34, 38, 2.5)]]],
  [/viewpoint|\bhill\b|\bmount(ain)?\b|\bmt\b|lookout|miradouro|mirador|volcano/i, "sky", [["gold", O(35, 12, 5)], ["green", "M2 41L19 12l11 17 4-5 12 17z"], ["cream", "M19 12l6.5 10-3.5-1.5-2.5 3-3-3-3.5 1.5z"]]],
  [/\bpark\b|champ.de.mars|\bparc\b|garden|jard[ií]n|\bparque|giardin|botanic/i, "sand", [["brown", B(16.6, 28, 2.8, 14) + B(31.7, 31, 2.6, 11)], ["green", O(18, 18.5, 11.5)], ["leaf", O(33, 26, 8)], ["green2", B(5, 40.5, 38, 2.5)]]],
];

/** For places without an emblem of their own: hotels, a friend's cafe, the way to the airport */
const PLAIN: Record<PlaceCategory | FlightPart, readonly [Base, Shape[], Move?, "flat"?]> = {
  stay: ["plum", [["gold", crescent(36, 12, 6)], ["cream", star(4, 2.2, 0.8, 12, 9) + star(4, 1.6, 0.6, 22, 13)], ["cream", O(15, 27.5, 5, 3)], ["blue", "M20 31v-2q0-4.5 4.5-4.5H35q5 0 5 5V31z"], ["cream", B(8, 30, 32, 5)], ["brown", B(5, 19, 3.6, 23) + B(39.4, 25, 3.6, 17) + B(5, 34.5, 38, 4)]]],
  food: ["orange", [["cream", O(24, 24, 13.5)], ["cream2", O(24, 24, 9.6), 1], ["green", petal(-50, 8, 2.8, 24, 27, true) + petal(50, 8, 2.8, 24, 27, true) + petal(0, 9, 2.8, 24, 27, true)], ["red", O(20.5, 27, 3.4) + O(27.5, 27, 3.4)], ["navy", "M4 9v7q0 3 2.5 3T9 16V9M6.5 9v30", 1.7], ["navy", "M43 9q-4.5 5-4.5 14H43z"], ["navy", "M42 22v17", 2]], undefined, "flat"],
  sight: ["teal", [["cream", "M8 16h8l3-5h10l3 5h8q3 0 3 3v18q0 3-3 3H8q-3 0-3-3V19q0-3 3-3z"], ["orange", B(5, 21, 38, 4)], ["navy", O(24, 28, 9.8)], ["sky", O(24, 28, 6.6)], ["cream", O(21.6, 25.6, 1.8)], ["red", O(38, 18.6, 1.3)]]],
  activity: ["rose", [["gold", "M6 20.5L35 9l2.3 5.8a3.7 3.7 0 0 0 2.7 6.9L42.5 27.5 13.5 39l-2.3-5.8a3.7 3.7 0 0 0-2.7-6.9z"], ["gold2", "M31.5 14l1 2.5M33.5 19l1 2.5M35.5 24l1 2.5", 1.6], ["cream", star(5, 6, 2.6, 21.5, 24.5)]], "swing", "flat"],
  transit: ["sky", [["navy", "M17 37l-5 6M31 37l5 6M14 40.5h20", 2.2], ["red", "M13 10q0-5 5-5h12q5 0 5 5v22q0 5-5 5H18q-5 0-5-5z"], ["navy", "M16 13q0-3 3-3h10q3 0 3 3v7H16z"], ["cream", B(13, 23, 22, 2)], ["gold", O(18, 30.5, 2) + O(30, 30.5, 2)]], "slide"],
  other: ["leaf", [["cream", "M5 29l12.7-4 12.6 4L43 25v14l-12.7 4-12.6-4L5 43z"], ["cream2", "M17.7 25l12.6 4v14l-12.6-4z"], ["red", "M24 35Q12.5 23 12.5 15.5a11.5 11.5 0 0 1 23 0Q35.5 23 24 35z"], ["cream", O(24, 15.5, 4.2)]]],
  in: ["gold", [["navy", "M18.5 14V7.5h11V14", 2.4], ["navy", O(14, 41, 2.2) + O(34, 41, 2.2)], ["blue", "M11 13h26q3 0 3 3v21q0 3-3 3H11q-3 0-3-3V16q0-3 3-3z"], ["cream", B(14, 13, 3, 27) + B(31, 13, 3, 27)], ["red", O(24, 26.5, 4)], ["cream", star(5, 2.4, 1, 24, 26.5)]], "swing"],
  fly: ["blue", [["sky", "M4 13h8M37 9h7M6 40h6M38 38h5", 1.8], ["cream", "M24 4q3.2 3 3.2 10v5.5L43 29v4.2l-15.8-5v9l5 3.8v3L24 42l-8.2 2v-3l5-3.8v-9L5 33.2V29l15.8-9.5V14Q20.8 7 24 4z"], ["navy", "M22.3 10.5q1.7-1.5 3.4 0", 1.4], ["orange", "M20.8 35.5h6.4v1.7l-3.2 2-3.2-2z"]], "settle"],
  out: ["gold", [["cream", "M17 9l19-3v32H17z"], ["navy", "M12 9h20q3 0 3 3v28q0 3-3 3H12z"], ["navy2", B(12, 9, 3.2, 34)], ["gold", O(25, 23, 6), 1.5], ["gold", O(25, 23, 2.4, 6) + "M19 23h12", 1], ["gold", B(20, 34, 10, 1.8)]], undefined, "flat"],
};

const paint = ([, ground, shapes, whole, light]: readonly [unknown, Ink, Shape[], Move?, "flat"?]): PlaceArt => ({
  sky: color(ground),
  shapes: shapes.map(([ink, d, line]) => ({
    ink: color(ink),
    // The background showing through a gap stays flat
    shade: light || ink === ground ? undefined : ink.endsWith("2") ? deeper(color(ink)) : SHADE[ink as Base],
    d,
    line,
    move: MOVES.get(d) ?? whole ?? (line ? "draw" : "settle"),
  })),
});

const plain = new Map<string, PlaceArt>();
export function plainArt(kind: PlaceCategory | FlightPart): PlaceArt {
  let art = plain.get(kind);
  if (!art) plain.set(kind, (art = paint([null, ...PLAIN[kind]])));
  return art;
}

const drawn = new Map<string, PlaceArt | null>();

/** The emblem for a place by its name, or null if it isn't one we've drawn */
export function placeArt(name: string): PlaceArt | null {
  const known = drawn.get(name);
  if (known !== undefined) return known;
  const match = ART.find(([names]) => names.test(name));
  const art = match ? paint(match) : null;
  drawn.set(name, art);
  return art;
}
