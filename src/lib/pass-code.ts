import type { PassCodeFormat, SavedPassCode } from "@/types/trip";

export const MAX_PASS_CODE_BYTES = 1500;
export const MAX_PASS_CODES_PER_TRIP = 100;
export const MAX_MODULE_SIDE = 400;

export const SUPPORTED_PASS_FORMATS = new Set<PassCodeFormat>([
  "QRCode",
  "Aztec",
  "PDF417",
  "DataMatrix",
]);

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** True when every byte is 7-bit printable/control ASCII so string mode avoids adding an ECI marker. */
export function isPureAscii(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] > 0x7f) return false;
  }
  return true;
}

/** Validates module grid dimensions and base64 bitmask length before rendering. */
export function isValidCodeMatrix(
  code: Pick<SavedPassCode, "format" | "modules" | "width" | "height">
): boolean {
  if (!SUPPORTED_PASS_FORMATS.has(code.format)) return false;
  if (
    typeof code.width !== "number" ||
    typeof code.height !== "number" ||
    !Number.isInteger(code.width) ||
    !Number.isInteger(code.height) ||
    code.width < 1 ||
    code.height < 1 ||
    code.width > MAX_MODULE_SIDE ||
    code.height > MAX_MODULE_SIDE
  ) {
    return false;
  }
  if (typeof code.modules !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(code.modules)) {
    return false;
  }
  const expectedBytes = Math.ceil((code.width * code.height) / 8);
  try {
    return base64ToBytes(code.modules).length === expectedBytes;
  } catch {
    return false;
  }
}

/** Packs a 1-byte-per-module grid (0 = black, >0 = white in zxing-cpp) into a compact base64 bitmask. */
export function packModules(symbolData: ArrayLike<number>, width: number, height: number): string {
  const total = width * height;
  const packed = new Uint8Array(Math.ceil(total / 8));
  for (let i = 0; i < total; i++) {
    if (symbolData[i] === 0) {
      packed[i >> 3] |= 1 << (7 - (i & 7));
    }
  }
  return bytesToBase64(packed);
}

/** Unpacks a base64 bitmask back into 0 (light) / 1 (dark) per module. */
export function unpackModules(modules: string, width: number, height: number): Uint8Array {
  const packed = base64ToBytes(modules);
  const total = width * height;
  const grid = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    grid[i] = (packed[i >> 3] >> (7 - (i & 7))) & 1;
  }
  return grid;
}

/** Strips empty outer rows/columns from a zxing symbol so we control the quiet zone exactly. */
export function trimSymbol(
  data: ArrayLike<number>,
  width: number,
  height: number
): { data: Uint8Array; width: number; height: number } {
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[y * width + x] === 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return { data: new Uint8Array(data), width, height };
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[y * w + x] = data[(minY + y) * width + (minX + x)];
    }
  }
  return { data: out, width: w, height: h };
}

function inFinder(x: number, y: number, w: number, h: number): boolean {
  return (x < 7 && y < 7) || (x >= w - 7 && y < 7) || (x < 7 && y >= h - 7);
}

function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${w - 2 * r}a${r} ${r} 0 0 1 -${r} -${r}v-${h - 2 * r}a${r} ${r} 0 0 1 ${r} -${r}z`;
}

export interface CodeSvgModel {
  vbW: number;
  vbH: number;
  stylizedQr: boolean;
  /** The three corner squares, filled evenodd */
  corners: string;
  /** The eyes of the faces inside them */
  eyes: string;
  /** Every other dark square */
  body: string;
}

const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 -${2 * r} 0z`;

/**
 * Scanners find a code by the solid square in each corner, so eyes can't be white holes: about half the scans fail.
 * This blue reads as dark to a camera, and to a gate's red light.
 */
export const CODE_EYES = "#36689f";

const cornerSquare = (x: number, y: number): string =>
  roundedRectPath(x, y, 7, 7, 2.1) + roundedRectPath(x + 1, y + 1, 5, 5, 1.15) + roundedRectPath(x + 2, y + 2, 3, 3, 1);

/** Each corner is one of the three friends from the startup screen. Blue's lids are half shut, as they are there. */
function cornerEyes(x: number, y: number, sleepy: boolean): string {
  const cy = y + 2.8;
  return [-0.6, 0.6]
    .map((side) => x + 3.5 + side)
    .map((cx) => (sleepy ? `M${cx - 0.34} ${cy - 0.1}h.68a.34 .34 0 0 1 -.68 0z` : circle(cx, cy, 0.3)))
    .join("");
}

/** The three corners of a small code, fast asleep, for a card with no ticket on it */
export const SLEEPING_CODE = {
  size: 21,
  corners: cornerSquare(0, 0) + cornerSquare(14, 0) + cornerSquare(0, 14),
  lids: [[0, 0], [14, 0], [0, 14]].map(([x, y]) => cornerEyes(x, y, true)).join(""),
  body: Array.from({ length: 21 * 21 }, (_, i) => [i % 21, Math.floor(i / 21)])
    .filter(([x, y]) => x % 2 === 0 && y % 2 === 0 && !(y < 8 && (x < 8 || x > 12)) && !(y > 12 && x < 8))
    .map(([x, y]) => circle(x + 0.5, y + 0.5, 0.42))
    .join(""),
};

/** Dark squares that touch run together like jelly, and one alone is a dot. */
function jellyPath(dark: (x: number, y: number) => boolean, width: number, height: number, qz: number): string {
  const parts: string[] = [];
  // Neighbours overlap a hair, so no seam shows between them
  const lap = 0.03;
  const bridge = 0.22;
  const round = 0.4;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const up = dark(x, y - 1);
      const down = dark(x, y + 1);
      const left = dark(x - 1, y);
      const right = dark(x + 1, y);
      const px = qz + x;
      const py = qz + y;
      if (!dark(x, y)) {
        // Fills the inside of a bend, so the join looks poured
        const bend = (cx: number, cy: number, sx: number, sy: number) =>
          parts.push(`M${cx} ${cy}h${sx * bridge}Q${cx} ${cy} ${cx} ${cy + sy * bridge}z`);
        if (up && left && dark(x - 1, y - 1)) bend(px, py, 1, 1);
        if (up && right && dark(x + 1, y - 1)) bend(px + 1, py, -1, 1);
        if (down && left && dark(x - 1, y + 1)) bend(px, py + 1, 1, -1);
        if (down && right && dark(x + 1, y + 1)) bend(px + 1, py + 1, -1, -1);
        continue;
      }
      const x0 = px - (left ? lap : 0);
      const x1 = px + 1 + (right ? lap : 0);
      const y0 = py - (up ? lap : 0);
      const y1 = py + 1 + (down ? lap : 0);
      const tl = up || left ? 0 : round;
      const tr = up || right ? 0 : round;
      const br = down || right ? 0 : round;
      const bl = down || left ? 0 : round;
      const turn = (r: number, dx: number, dy: number) => (r ? `a${r} ${r} 0 0 1 ${dx * r} ${dy * r}` : "");
      parts.push(
        `M${x0 + tl} ${y0}H${x1 - tr}${turn(tr, 1, 1)}V${y1 - br}${turn(br, -1, 1)}H${x0 + bl}${turn(bl, -1, -1)}V${y0 + tl}${turn(tl, 1, -1)}z`
      );
    }
  }
  return parts.join("");
}

/**
 * Pure geometry model for React SVG rendering (no HTML string interpolation).
 * Returns null if the code dimensions or packed module buffer are invalid.
 */
export function buildPassCodeModel(
  code: Pick<SavedPassCode, "format" | "modules" | "width" | "height">
): CodeSvgModel | null {
  if (!isValidCodeMatrix(code)) return null;
  const { format, width, height } = code;
  const grid = unpackModules(code.modules, width, height);
  const qz = 4;
  // zxing-cpp PDF417 already repeats each row 3x, so never multiply height again
  const vbW = width + qz * 2;
  const vbH = height + qz * 2;
  const stylizedQr = format === "QRCode" && width >= 21 && width === height;

  if (stylizedQr) {
    const dark = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < width && y < height && !inFinder(x, y, width, height) && grid[y * width + x] === 1;
    return {
      vbW,
      vbH,
      stylizedQr,
      corners: cornerSquare(qz, qz) + cornerSquare(qz + width - 7, qz) + cornerSquare(qz, qz + height - 7),
      eyes:
        cornerEyes(qz, qz, false) + cornerEyes(qz + width - 7, qz, false) + cornerEyes(qz, qz + height - 7, true),
      body: jellyPath(dark, width, height, qz),
    };
  }

  const bars: string[] = [];
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      if (!grid[y * width + x]) {
        x++;
        continue;
      }
      let end = x + 1;
      while (end < width && grid[y * width + end]) end++;
      const w = Number((end - x + 0.02).toFixed(2));
      bars.push(`M${qz + x} ${qz + y}h${w}v1.02h-${w}z`);
      x = end;
    }
  }
  return { vbW, vbH, stylizedQr, corners: "", eyes: "", body: bars.join("") };
}

/** Serializes the validated geometry model to an SVG string (used only for raster verification). */
export function buildPassCodeSvg(
  code: Pick<SavedPassCode, "format" | "modules" | "width" | "height">
): string | null {
  const model = buildPassCodeModel(code);
  if (!model) return null;
  const paper = "#ffffff";
  const ink = "#1b2230";
  const parts = [
    `<rect width="${model.vbW}" height="${model.vbH}" fill="${paper}"/>`,
    `<path fill="${ink}" fill-rule="evenodd" d="${model.corners}"/>`,
    `<path fill="${CODE_EYES}" d="${model.eyes}"/>`,
    `<path fill="${ink}" d="${model.body}"/>`,
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${model.vbW} ${model.vbH}" shape-rendering="${
    model.stylizedQr ? "geometricPrecision" : "crispEdges"
  }">${parts.join("")}</svg>`;
}

/** True when a QR square would fall below 3px on a 308px phone pad (around 500+ chars). */
export function isCodeTooDense(code: Pick<SavedPassCode, "format" | "width">, padPx = 308): boolean {
  if (code.format === "PDF417") return false;
  return padPx / (code.width + 8) < 3;
}

/** True when PDF417 bars get thin on a portrait phone screen. */
export function isPdf417Thin(code: Pick<SavedPassCode, "format" | "width">, padPx = 308): boolean {
  return code.format === "PDF417" && padPx / (code.width + 8) < 2.2;
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export interface CodeMeta {
  hasECI?: boolean;
  contentType?: string;
  symbologyIdentifier?: string;
}

export interface EncodedCodeDraft {
  format: PassCodeFormat;
  data: string;
  modules: string;
  width: number;
  height: number;
  dense: boolean;
}

const scanBase = () =>
  typeof window !== "undefined"
    ? `${window.location.origin}${(process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "")}/scan`
    : null;

async function rasterizeSvgInBrowser(svg: string, width: number, height: number): Promise<ImageData> {
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("SVG render failed"));
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export type SvgRasterizer = (
  svg: string,
  width: number,
  height: number
) => Promise<ImageData | { data: Uint8ClampedArray; width: number; height: number }>;

/**
 * Writes payload into a barcode matrix (string mode for pure ASCII to avoid spurious ECI/Binary markers),
 * draws our exact SVG, reads it back, and requires format, bytes, hasECI, contentType and symbologyIdentifier to match.
 */
export async function buildVerifiedPassCode(
  format: PassCodeFormat,
  bytes: Uint8Array,
  rasterize?: SvgRasterizer,
  expectedMeta?: CodeMeta
): Promise<EncodedCodeDraft | null> {
  if (!SUPPORTED_PASS_FORMATS.has(format)) return null;
  if (bytes.length === 0 || bytes.length > MAX_PASS_CODE_BYTES) return null;

  const base = scanBase();
  const { prepareZXingModule: prepWriter, writeBarcode } = await import("zxing-wasm/writer");
  if (base) {
    prepWriter({ overrides: { locateFile: (name: string) => `${base}/${name}` } });
  }

  // Use string input for pure ASCII (unless original explicitly had Binary/ECI), avoiding ECI markers
  const useAsciiString =
    isPureAscii(bytes) &&
    !expectedMeta?.hasECI &&
    expectedMeta?.contentType !== "Binary";
  const input: string | Uint8Array = useAsciiString
    ? new TextDecoder("ascii").decode(bytes)
    : bytes;

  const written = await writeBarcode(input, {
    format,
    withQuietZones: false,
    ...(format === "QRCode" ? { options: "ecLevel=M" } : {}),
  });
  if (written.error || !written.symbol?.data?.length) return null;

  const trimmed = trimSymbol(written.symbol.data, written.symbol.width, written.symbol.height);
  if (
    trimmed.width < 1 ||
    trimmed.height < 1 ||
    trimmed.width > MAX_MODULE_SIDE ||
    trimmed.height > MAX_MODULE_SIDE
  ) {
    return null;
  }

  const modules = packModules(trimmed.data, trimmed.width, trimmed.height);
  const draft: EncodedCodeDraft = {
    format,
    data: bytesToBase64(bytes),
    modules,
    width: trimmed.width,
    height: trimmed.height,
    dense: isCodeTooDense({ format, width: trimmed.width }),
  };

  const svg = buildPassCodeSvg(draft);
  if (!svg) return null;
  const vbW = trimmed.width + 8;
  const vbH = trimmed.height + 8;
  const scale = Math.max(4, Math.min(10, Math.ceil(480 / Math.max(vbW, vbH))));

  const { prepareZXingModule: prepReader, readBarcodes } = await import("zxing-wasm/reader");
  if (base) {
    prepReader({ overrides: { locateFile: (name: string) => `${base}/${name}` } });
  }

  // A reader can miss a good code at one unlucky size, so it gets a second one
  for (const size of [scale, scale * 0.6]) {
    const image = await (rasterize ?? rasterizeSvgInBrowser)(svg, Math.round(vbW * size), Math.round(vbH * size));
    const decoded = await readBarcodes(image as ImageData, {
      formats: [format],
      tryHarder: true,
      maxNumberOfSymbols: 2,
    });
    const match = decoded.find((entry) => {
      if (entry.format !== format || !entry.bytes || !sameBytes(entry.bytes, bytes)) return false;
      if (expectedMeta) {
        if (expectedMeta.hasECI !== undefined && entry.hasECI !== expectedMeta.hasECI) return false;
        if (expectedMeta.contentType !== undefined && entry.contentType !== expectedMeta.contentType) return false;
        if (
          expectedMeta.symbologyIdentifier !== undefined &&
          entry.symbologyIdentifier !== expectedMeta.symbologyIdentifier
        ) {
          return false;
        }
      }
      return true;
    });
    if (match) return draft;
  }
  return null;
}
