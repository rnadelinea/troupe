import { Worker } from "node:worker_threads";

/**
 * The words in a PDF, or null if there are none to be had: damaged, locked, too slow, a scan, or pdfjs isn't installed.
 * The file comes from a stranger, so it is read in a thread that can be stopped and has little memory.
 */
export function pdfText(body, { pages = 60, chars = 500000, timeout = 15000 } = {}) {
  return new Promise((done) => {
    // stdout and stderr are kept: only protocol messages may reach the client
    const worker = new Worker(new URL("./pdf-worker.mjs", import.meta.url), {
      workerData: { body, pages, chars }, stdout: true, stderr: true, env: {}, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 256 },
    });
    const end = (text) => {
      clearTimeout(timer);
      worker.terminate();
      done(text);
    };
    const timer = setTimeout(end, timeout, null);
    worker.on("message", (text) => end(text.replace(/[^\S\n]+/g, " ").replace(/\n\s+/g, "\n").trim() || null));
    worker.on("error", () => end(null));
    worker.on("exit", () => end(null));
  });
}
