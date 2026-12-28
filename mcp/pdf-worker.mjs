import { fileURLToPath } from "node:url";
import { parentPort, workerData } from "node:worker_threads";

// Runs in its own thread, see pdf.mjs. Text only: nothing in the file is drawn or run.
const { body, pages, chars } = workerData;
const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
// Japanese files often need these tables to turn glyphs into letters
const cMapUrl = fileURLToPath(new URL("../../cmaps/", import.meta.resolve("pdfjs-dist/legacy/build/pdf.mjs"))).replaceAll("\\", "/");
const pdf = await getDocument({ data: new Uint8Array(body), cMapUrl, cMapPacked: true, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
let text = "";
for (let n = 1; n <= Math.min(pdf.numPages, pages) && text.length < chars; n++) {
  const { items } = await (await pdf.getPage(n)).getTextContent();
  text += items.map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : "")).join("") + "\n\n";
}
parentPort.postMessage(text.slice(0, chars));
