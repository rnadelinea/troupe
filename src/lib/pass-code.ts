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
  finderRings: string[];
  finderCenters: Array<{ x: number; y: number }>;
  rects: Array<{ x: number; y: number; w: number; h: number; rx?: number }>;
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

  const finderRings: string[] = [];
  const finderCenters: Array<{ x: number; y: number }> = [];
  const rects: Array<{ x: number; y: number; w: number; h: number; rx?: number }> = [];
  const stylizedQr = format === "QRCode" && width >= 21 && width === height;

  if (stylizedQr) {
    for (const [ox, oy] of [
      [qz, qz],
      [qz + width - 7, qz],
      [qz, qz + height - 7],
    ]) {
      finderRings.push(`${roundedRectPath(ox, oy, 7, 7, 2)} ${roundedRectPath(ox + 1, oy + 1, 5, 5, 1)}`);
      finderCenters.push({ x: ox + 2, y: oy + 2 });
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!grid[y * width + x] || inFinder(x, y, width, height)) continue;
        // Slight overlap joins adjacent squares cleanly under tilt and blur
        rects.push({
          x: Number((qz + x - 0.03).toFixed(2)),
          y: Number((qz + y - 0.03).toFixed(2)),
          w: 1.06,
          h: 1.06,
          rx: 0.3,
        });
      }
    }
  } else {
    for (let y = 0; y < height; y++) {
      let x = 0;
      while (x < width) {
        if (!grid[y * width + x]) {
          x++;
          continue;
        }
        let end = x + 1;
        while (end < width && grid[y * width + end]) end++;
        rects.push({
          x: qz + x,
          y: qz + y,
          w: Number((end - x + 0.02).toFixed(2)),
          h: 1.02,
        });
        x = end;
      }
    }
  }

  return { vbW, vbH, stylizedQr, finderRings, finderCenters, rects };
}

/** Serializes the validated geometry model to an SVG string (used only for raster verification). */
export function buildPassCodeSvg(
  code: Pick<SavedPassCode, "format" | "modules" | "width" | "height">
): string | null {
  const model = buildPassCodeModel(code);
  if (!model) return null;
  const paper = "#ffffff";
  const ink = "#1b2230";
  const parts: string[] = [`<rect width="${model.vbW}" height="${model.vbH}" fill="${paper}"/>`];
  for (const d of model.finderRings) {
    parts.push(`<path fill="${ink}" fill-rule="evenodd" d="${d}"/>`);
  }
  for (const c of model.finderCenters) {
    parts.push(`<rect x="${c.x}" y="${c.y}" width="3" height="3" rx="0.9" fill="${ink}"/>`);
  }
  for (const r of model.rects) {
    parts.push(
      r.rx
        ? `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="${r.rx}" fill="${ink}"/>`
        : `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${ink}"/>`
    );
  }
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
  const image = await (rasterize ?? rasterizeSvgInBrowser)(svg, vbW * scale, vbH * scale);

  const { prepareZXingModule: prepReader, readBarcodes } = await import("zxing-wasm/reader");
  if (base) {
    prepReader({ overrides: { locateFile: (name: string) => `${base}/${name}` } });
  }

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
  if (!match) return null;
  return draft;
}
