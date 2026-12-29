// Copies the ticket readers into public/scan, so tickets are read on the phone and
// nothing is fetched from another site. Runs before dev and build; git ignores the copies.
import { copyFileSync, mkdirSync } from "node:fs";

const from = new URL("../node_modules/", import.meta.url);
const to = new URL("../public/scan/", import.meta.url);
mkdirSync(to, { recursive: true });

const files = [
  "zxing-wasm/dist/reader/zxing_reader.wasm",
  "zxing-wasm/dist/writer/zxing_writer.wasm",
  "pdfjs-dist/legacy/build/pdf.min.mjs",
  "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  "tesseract.js/dist/worker.min.js",
  "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js",
  "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
];
for (const file of files) copyFileSync(new URL(file, from), new URL(file.split("/").pop(), to));
