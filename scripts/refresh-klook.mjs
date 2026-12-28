import { readFile, writeFile, rename } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const file = new URL("../data/klook.json", import.meta.url);

async function loadPage(source, row) {
  if (source !== "--live") return readFile(join(source, row.id + ".txt"), "utf8");
  const url = new URL(row.klookUrl);
  if (url.origin !== "https://www.klook.com" || !url.pathname.startsWith("/activity/" + row.id + "-")) {
    throw new Error("Unexpected activity URL");
  }
  await delay(2000);
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("HTTP " + response.status);
  const html = await response.text();
  if (!/<h1\b/i.test(html)) throw new Error("No activity heading. Use saved page text.");
  return html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<[^>]+>/g, "\n").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&");
}

export function extract(row, text) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const header = lines.slice(0, 35).join(" ").toLowerCase();
  const keywords = row.title.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  if (keywords.filter(word => header.includes(word)).length < 2) throw new Error("Title mismatch");
  const start = lines.findIndex(line => line.toLowerCase() === row.anchor.toLowerCase());
  if (start < 0) throw new Error("Missing package marker " + row.anchor);
  const section = lines.slice(start + 1, start + 14).join("\n").split(/\n(?:Reviews|You might also like|Recommended for you)\b/i)[0];
  const match = section.match(/^(?:From\s+)?US\$\s*([\d,]+(?:\.\d{1,2})?)(?=\s|$)/im);
  const price = Number(match?.[1].replaceAll(",", ""));
  if (!(price > 0) || Math.abs(price / row.price - 1) > 0.35) {
    throw new Error("Missing USD price or large change. Review package manually.");
  }
  const rating = header.match(/\b([0-5]\.\d)\s*\/\s*5\b/)?.[1];
  const reviews = header.match(/\b([\d,.]+k?)\s+reviews\b/)?.[1].toUpperCase();
  // Omit absent fields so Object.assign keeps existing rating/reviews in data/klook.json.
  return {
    price,
    ...(rating ? { rating } : {}),
    ...(reviews ? { reviews } : {}),
    checked: new Date().toISOString().slice(0, 10),
  };
}

async function main() {
  const catalog = JSON.parse(await readFile(file, "utf8"));
  const [source, ...ids] = process.argv.slice(2);
  if (!source || ids.some(id => !catalog.some(row => row.id === id))) {
    throw new Error("Usage: npm run klook:refresh -- <text-directory|--live> [activity IDs...]");
  }
  let updated = 0;
  for (const row of catalog) {
    if (ids.length && !ids.includes(row.id)) continue;
    try {
      const next = extract(row, await loadPage(source, row));
      console.log(row.id, row.title, row.price, "->", next.price, "USD");
      Object.assign(row, next);
      updated++;
    } catch (error) {
      console.warn(row.id, "unchanged:", error.message);
      process.exitCode = 1;
      if (source === "--live" && /HTTP (403|429)|No activity heading/.test(error.message)) break;
    }
  }
  if (updated) {
    const temp = new URL("./klook.json.tmp", file);
    await writeFile(temp, JSON.stringify(catalog, null, 2) + "\n");
    await rename(temp, file);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
