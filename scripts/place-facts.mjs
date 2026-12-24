/**
 * Turns what the guide's MCP server saved into what the app needs.
 * Quotes and agent names stay behind: they are evidence, not content.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mergeOverlay } from "../mcp/rules.mjs";

const data = (file) => fileURLToPath(new URL(`../data/${file}`, import.meta.url));
const read = (file, fallback) => (existsSync(data(file)) ? JSON.parse(readFileSync(data(file), "utf8")) : fallback);

export function appFacts() {
  const overlay = read("place-overlay.json", {});
  const places = new Map(mergeOverlay([...read("curated-places.json", [])], overlay).map((p) => [p.id, p]));
  const facts = [];
  for (const [id, entry] of Object.entries(read("place-facts.json", { places: {} }).places)) {
    const place = places.get(id);
    if (!place) continue;
    const out = {};
    for (const [field, list] of Object.entries(entry.facts)) {
      if (list.length) out[field] = list.map(({ value, from, to, url, checked }) => ({ value, from, to, url, checked }));
    }
    if (Object.keys(out).length) facts.push({ name: place.name, city: place.city, facts: out });
  }
  const guide = {};
  for (const [id, change] of Object.entries(overlay.places ?? {})) {
    if (change.retired) guide[id] = null;
    else if (change.guide) guide[id] = change.guide;
  }
  return JSON.stringify({ facts, guide }) + "\n";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = data("place-facts.app.json");
  const next = appFacts();
  // Left alone when nothing changed, so a build doesn't mark it as edited over its line endings
  if (!existsSync(file) || readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== next) writeFileSync(file, next);
}
