// Serves the static export the way GitHub Pages does, under /troupe/
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";

const root = resolve("out");
const base = "/troupe";
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

const fileAt = (path) => {
  try {
    const stat = statSync(path);
    return stat.isDirectory() ? fileAt(join(path, "index.html")) : path;
  } catch {
    return null;
  }
};

createServer((request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  let file = null;
  if (pathname.startsWith(base + "/")) {
    const path = resolve(root, "." + decodeURIComponent(pathname.slice(base.length)));
    if (path === root || path.startsWith(root + sep)) file = fileAt(path);
  }
  const found = file ?? join(root, "404.html");
  response.writeHead(file ? 200 : 404, { "content-type": types[extname(found)] ?? "application/octet-stream" });
  createReadStream(found).pipe(response);
}).listen(Number(process.env.PORT ?? 3207), "127.0.0.1");
