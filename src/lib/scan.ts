import { readStay, type StayBooking } from "@/lib/stay-reader";
import { isSureRef, layoutText, mergeFlights, readPass, readPrint, type FoundFlight, type Word } from "@/lib/ticket";
import { bytesToBase64, SUPPORTED_PASS_FORMATS } from "@/lib/pass-code";
import type { PassCodeFormat } from "@/types/trip";

// Everything here runs on the phone: the ticket is never uploaded to be read.
const files = () =>
  `${window.location.origin}${(process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "")}/scan`;

export class ScanError extends Error {}

const MAX_SIDE = 2600;
const MAX_PAGES = 6;

async function imageOf(file: File): Promise<HTMLCanvasElement> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ScanError("Can’t open that file. Use a photo, screenshot or PDF.");
  }
  // Pictures sent through a chat arrive small, and small print reads better enlarged
  const longest = Math.max(bitmap.width, bitmap.height);
  const scale = longest < 1500 ? Math.min(2, 1900 / longest) : Math.min(1, MAX_SIDE / longest);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

async function barcodes(canvas: HTMLCanvasElement): Promise<string[]> {
  const { prepareZXingModule, readBarcodes } = await import("zxing-wasm/reader");
  prepareZXingModule({ overrides: { locateFile: (name: string) => `${files()}/${name}` } });
  const image = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  const found = await readBarcodes(image, {
    formats: ["PDF417", "Aztec", "QRCode", "DataMatrix"],
    tryHarder: true,
    maxNumberOfSymbols: 8,
  });
  return found.map((b) => b.text);
}

/** Paper is rarely held straight, and the wide barcode only reads within a few degrees. */
const TILTS = [0, 6, -6, 12, -12, 18, -18, 24, -24];

function tilted(canvas: HTMLCanvasElement, degrees: number): HTMLCanvasElement {
  const turn = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.abs(Math.sin(turn))];
  const out = document.createElement("canvas");
  out.width = Math.round(canvas.width * cos + canvas.height * sin);
  out.height = Math.round(canvas.height * cos + canvas.width * sin);
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate(turn);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

/** The boarding passes in a picture, and the picture turned the way they read. */
async function passesIn(canvas: HTMLCanvasElement, near: string, tilts: number[]) {
  for (const degrees of tilts) {
    const page = degrees === 0 ? canvas : tilted(canvas, degrees);
    const passes = (await barcodes(page)).flatMap((code) => readPass(code, near));
    if (passes.length > 0) return { passes, page };
  }
  return { passes: [], page: canvas };
}

/** The words in the pictures, read a second way when the first try isn't `enough`. */
async function words(
  canvases: HTMLCanvasElement[],
  enough: (text: string) => boolean
): Promise<string[]> {
  const { createWorker, OEM, PSM } = await import("tesseract.js");
  const worker = await createWorker("eng", OEM.LSTM_ONLY, {
    workerPath: `${files()}/worker.min.js`,
    corePath: files(),
    langPath: files(),
    workerBlobURL: false,
  });
  try {
    const readings: string[] = [];
    // Tickets are scattered bits of text, so that is tried before reading them like a page
    for (const mode of [PSM.SPARSE_TEXT, PSM.AUTO]) {
      await worker.setParameters({ tessedit_pageseg_mode: mode });
      const pages: string[] = [];
      for (const canvas of canvases) {
        const { data } = await worker.recognize(canvas, { rotateAuto: true }, { blocks: true });
        const found = (data.blocks ?? [])
          .flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)))
          .map((w): Word => ({
            text: w.text,
            x: w.bbox.x0,
            y: w.bbox.y0,
            width: w.bbox.x1 - w.bbox.x0,
            height: w.bbox.y1 - w.bbox.y0,
          }));
        // A phone screenshot has the phone's own clock along the top
        const isScreen = canvas.height > canvas.width * 1.6;
        pages.push(layoutText(found.filter((w) => !isScreen || w.y > canvas.height * 0.045)));
      }
      const text = pages.join("\n");
      readings.push(text);
      if (enough(text)) break;
    }
    return readings;
  } finally {
    await worker.terminate();
  }
}

/** The parts of pdf.js used here. It loads from its own file, which bundlers trip over. */
interface PdfPage {
  getTextContent(): Promise<{
    items: Array<{ str?: string; transform?: number[]; width?: number; height?: number }>;
  }>;
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvas: HTMLCanvasElement; viewport: unknown }): { promise: Promise<void> };
}
interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(o: { data: ArrayBuffer }): {
    promise: Promise<{ numPages: number; getPage(n: number): Promise<PdfPage> }>;
    destroy(): Promise<void>;
  };
}

async function readPdf(file: File): Promise<{ text: string; words: Word[][]; pages: HTMLCanvasElement[]; total: number }> {
  const pdfjs = (await import(/* webpackIgnore: true */ `${files()}/pdf.min.mjs`)) as PdfJs;
  pdfjs.GlobalWorkerOptions.workerSrc = `${files()}/pdf.worker.min.mjs`;
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  try {
    const pdf = await task.promise.catch((e: Error) => {
      throw new ScanError(
        e.name === "PasswordException"
          ? "This PDF has a password. Take a screenshot of it instead."
          : "Can’t open that PDF. Try a screenshot of it."
      );
    });
    let text = "";
    const printed: Word[][] = [];
    const pages: HTMLCanvasElement[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n++) {
      const page = await pdf.getPage(n);
      const words: Word[] = [];
      for (const { str, transform, width = 0, height = 0 } of (await page.getTextContent()).items) {
        if (!str?.trim() || !transform) continue;
        // PDFs place text by its baseline, counting up from the bottom
        words.push({ text: str.trim(), x: transform[4], y: -transform[5] - height, width, height });
      }
      printed.push(words);
      text += layoutText(words);
      text += "\n";
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(3, MAX_SIDE / Math.max(size.width, size.height)) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      pages.push(canvas);
    }
    return { text, words: printed, pages, total: pdf.numPages };
  } finally {
    void task.destroy();
  }
}

export const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** A PDF's pages as pictures, so it is kept and shared like any other booking photo,
 * and the hotel stay it confirms, if it clearly does. */
export async function pdfPictures(file: File): Promise<{ pictures: File[]; left: number; stay?: StayBooking }> {
  const { words, pages, total } = await readPdf(file);
  const stay = words.map(readStay).find((s) => s !== null);
  const name = stay?.name ?? file.name.replace(/\.pdf$/i, "");
  const pictures = await Promise.all(
    pages.map(async (page, i) => {
      const blob = await new Promise<Blob | null>((done) => page.toBlob(done, "image/jpeg", 0.95));
      if (!blob) throw new ScanError("Can’t open that PDF. Try a screenshot of it.");
      const part = pages.length > 1 ? ` (${i + 1})` : "";
      return new File([blob], `${name}${part}.jpg`, { type: "image/jpeg" });
    })
  );
  return { pictures, left: total - pages.length, ...(stay ? { stay } : {}) };
}

const complete = (f: FoundFlight) => Boolean(f.fromCode && f.date && f.departTime && f.arriveTime);

/** The flights on a boarding pass or ticket, from its barcode first and its text second. */
export async function scanTicket(file: File, near: string): Promise<FoundFlight[]> {
  const pdf = isPdf(file);
  const { text, pages } = pdf ? await readPdf(file) : { text: "", pages: [await imageOf(file)] };

  const passes: FoundFlight[] = [];
  const straight: HTMLCanvasElement[] = [];
  for (const picture of pages) {
    const read = await passesIn(picture, near, pdf ? [0] : TILTS).catch(() => ({ passes: [], page: picture }));
    passes.push(...read.passes);
    straight.push(read.page);
  }
  const read = (print: string) => mergeFlights(passes, readPrint(print, near, passes));
  const isDone = (flights: FoundFlight[]) => flights.length > 0 && flights.every(complete);
  let found = read(text);
  if (text.trim().length < 40 && !isDone(found)) {
    // Reading the picture's words is the slow part, so only when something is missing
    const isSure = (f: FoundFlight, readings: string[]) =>
      !f.bookingRef || passes.some((p) => p.bookingRef === f.bookingRef) || isSureRef(f.bookingRef, readings);
    const readings = await words(straight, (print) => {
      const flights = read(print);
      return isDone(flights) && flights.every((f) => isSure(f, [print]));
    }).catch(() => []);
    const tries = readings.map(read);
    found = (tries.find(isDone) ?? tries.find((f) => f.length > 0) ?? found).map((f) =>
      isSure(f, readings) ? f : { ...f, bookingRef: undefined, isRefUnclear: true }
    );
  }
  if (found.length === 0) {
    throw new ScanError("No flight found. Try a sharper, closer photo or paste the booking email.");
  }
  return found;
}

export interface ScannedPassCode {
  format: PassCodeFormat;
  bytes: Uint8Array;
  text: string;
  hasECI: boolean;
  contentType: string;
  symbologyIdentifier: string;
}

/** Reads 2D ticket codes from raw canvas/video ImageData, returning exact bytes, format and metadata. */
export async function scanPassCodesFromImageData(image: ImageData): Promise<ScannedPassCode[]> {
  const { prepareZXingModule, readBarcodes } = await import("zxing-wasm/reader");
  prepareZXingModule({ overrides: { locateFile: (name: string) => `${files()}/${name}` } });
  const found = await readBarcodes(image, {
    formats: ["QRCode", "Aztec", "PDF417", "DataMatrix"],
    tryHarder: true,
    maxNumberOfSymbols: 8,
  });
  const out: ScannedPassCode[] = [];
  const seen = new Set<string>();
  for (const item of found) {
    if (!SUPPORTED_PASS_FORMATS.has(item.format as PassCodeFormat) || !item.bytes?.length) continue;
    const key = `${item.format}:${bytesToBase64(item.bytes)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      format: item.format as PassCodeFormat,
      bytes: new Uint8Array(item.bytes),
      text: item.text ?? "",
      hasECI: Boolean(item.hasECI),
      contentType: item.contentType ?? "",
      symbologyIdentifier: item.symbologyIdentifier ?? "",
    });
  }
  return out;
}

/** Reads all 2D ticket codes from a photo, screenshot or PDF on-device. */
export async function scanPassCodesFromFile(file: File): Promise<ScannedPassCode[]> {
  const pdf = isPdf(file);
  const pages = pdf ? (await readPdf(file)).pages : [await imageOf(file)];
  const out: ScannedPassCode[] = [];
  const seen = new Set<string>();
  for (const picture of pages) {
    for (const degrees of pdf ? [0] : TILTS) {
      const page = degrees === 0 ? picture : tilted(picture, degrees);
      const image = page.getContext("2d")!.getImageData(0, 0, page.width, page.height);
      const found = await scanPassCodesFromImageData(image).catch(() => []);
      for (const code of found) {
        const key = `${code.format}:${bytesToBase64(code.bytes)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(code);
      }
      if (found.length > 0) break;
    }
  }
  return out;
}
