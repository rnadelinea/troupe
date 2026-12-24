#!/usr/bin/env node
/**
 * Builds and optionally refreshes Troupe's per-city static JSON catalog
 * in public/catalog/<slug>.json + public/catalog/index.json.
 *
 * Modes:
 *   node scripts/refresh-catalog.mjs          (offline-safe build from curated + existing cached files)
 *   node scripts/refresh-catalog.mjs --live   (fetches Wikipedia Geosearch + OSM Overpass per city)
 */

import { mergeOverlay } from "../mcp/rules.mjs";
import { worthShowing } from "./place-filter.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CITIES_PATH = path.join(ROOT, "data", "cities.json");
const CURATED_PATH = path.join(ROOT, "data", "curated-places.json");
const OUT_DIR = path.join(ROOT, "public", "catalog");

const IS_LIVE = process.argv.includes("--live");
const MAX_PER_CITY = 45;
/** A city with this many hand-checked places is never topped up from the web. */
const CHECKED_CITY = 15;
const CATEGORY_CAPS = {
  sights: 12,
  restaurants: 12,
  cafes: 7,
  activities: 8,
  shopping: 6,
};

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

const USER_AGENT = "TroupeTripPlannerCatalogBot/1.0 (https://github.com/rnadelinea/troupe)";

function normalizeName(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function slugify(str) {
  return normalizeName(str).replace(/\s+/g, "-") || "place";
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isDuplicate(candidate, existing) {
  const cNorm = normalizeName(candidate.name);
  if (!cNorm) return true;
  for (const item of existing) {
    const eNorm = normalizeName(item.name);
    if (eNorm === cNorm) return true;
    // Also treat near-identical coordinates + overlapping prefix as duplicate
    if (
      Number.isFinite(candidate.lat) &&
      Number.isFinite(candidate.lng) &&
      Number.isFinite(item.lat) &&
      Number.isFinite(item.lng) &&
      haversineMeters(candidate.lat, candidate.lng, item.lat, item.lng) < 120
    ) {
      if (eNorm.includes(cNorm) || cNorm.includes(eNorm)) return true;
      const cWords = new Set(cNorm.split(" ").filter((w) => w.length > 2));
      const eWords = eNorm.split(" ").filter((w) => w.length > 2);
      const overlap = eWords.filter((w) => cWords.has(w)).length;
      if (overlap >= 2) return true;
    }
  }
  return false;
}

const SKIP_WIKI_PATTERN =
  /^(list of|outline of|index of|history of|timeline of|demographics of|economy of|geography of|culture of|climate of|education in|transportation in|district|ward|prefecture|province|municipality|borough|arrondissement|county|embassy of|consulate|hospital|university|college|school of|station|railway station|metro station|subway station|airport)/i;

function classifyWikiPlace(title, description, extract) {
  const text = `${title} ${description || ""} ${extract || ""}`.toLowerCase();
  if (SKIP_WIKI_PATTERN.test(title.trim())) return null;
  if (/\b(disambiguation|district of|ward of|administrative|municipality in|electoral|embassy|university|hospital|elementary|high school|cemetery|residential)\b/.test(text)) {
    return null;
  }
  if (/\b(market|bazaar|shopping mall|department store|shopping street|arcade)\b/.test(text)) {
    return { category: "other", listCategoryKey: "shopping", duration: 90 };
  }
  if (/\b(restaurant|diner|izakaya|steakhouse|ramen|bistro|eatery|food hall)\b/.test(text)) {
    return { category: "food", listCategoryKey: "restaurants", duration: 75 };
  }
  if (/\b(cafe|coffeehouse|coffee shop|bakery|tea house|teahouse)\b/.test(text)) {
    return { category: "food", listCategoryKey: "cafes", duration: 60 };
  }
  if (/\b(museum|gallery|theme park|amusement park|zoo|aquarium|observatory|theater|theatre|opera|concert hall|stadium|arena)\b/.test(text)) {
    return { category: "activity", listCategoryKey: "activities", duration: 120 };
  }
  return { category: "sight", listCategoryKey: "sights", duration: 75 };
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        "User-Agent": USER_AGENT,
        ...(options.headers || {}),
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWikipediaPlaces(cityMeta) {
  const url =
    `https://en.wikipedia.org/w/api.php?action=query&generator=geosearch` +
    `&ggscoord=${cityMeta.lat}|${cityMeta.lng}` +
    `&ggsradius=10000&ggslimit=25&prop=coordinates|description|extracts` +
    `&exintro=1&explaintext=1&exsentences=1&exlimit=25&format=json&origin=*`;

  const json = await fetchJsonWithTimeout(url, {}, 12000);
  const pages = Object.values(json?.query?.pages || {});
  const results = [];

  for (const page of pages) {
    const title = page?.title?.trim();
    const coord = page?.coordinates?.[0];
    if (!title || !coord || !Number.isFinite(coord.lat) || !Number.isFinite(coord.lon)) {
      continue;
    }
    const desc = page?.description?.trim() || "";
    const extract = page?.extract?.trim() || "";
    const cls = classifyWikiPlace(title, desc, extract);
    if (!cls) continue;

    // Keep short, readable note from description/extract
    const note = extract
      ? extract.length > 180
        ? extract.slice(0, 177).trimEnd() + "…"
        : extract
      : desc || undefined;

    results.push({
      id: `wk-${cityMeta.slug}-${slugify(title)}`,
      name: title,
      address: `${title}, ${cityMeta.city}, ${cityMeta.country}`,
      city: cityMeta.city,
      country: cityMeta.country,
      lat: Number(coord.lat.toFixed(5)),
      lng: Number(coord.lon.toFixed(5)),
      category: cls.category,
      listCategoryKey: cls.listCategoryKey,
      defaultDurationMinutes: cls.duration,
      ...(note ? { notes: note } : {}),
      source: "wikipedia",
    });
  }

  return results;
}

function classifyOverpassTags(tags) {
  const amenity = tags.amenity || "";
  const tourism = tags.tourism || "";
  const shop = tags.shop || "";
  if (amenity === "cafe") {
    return { category: "food", listCategoryKey: "cafes", duration: 60 };
  }
  if (/^(restaurant|food_court|fast_food)$/.test(amenity)) {
    return { category: "food", listCategoryKey: "restaurants", duration: 75 };
  }
  if (amenity === "marketplace" || /^(mall|department_store|souvenir)$/.test(shop)) {
    return { category: "other", listCategoryKey: "shopping", duration: 90 };
  }
  if (/^(museum|gallery|theme_park|zoo|aquarium)$/.test(tourism)) {
    return { category: "activity", listCategoryKey: "activities", duration: 120 };
  }
  if (/^(attraction|viewpoint|monument)$/.test(tourism)) {
    return { category: "sight", listCategoryKey: "sights", duration: 75 };
  }
  return null;
}

function scoreOverpassElement(el) {
  const tags = el.tags || {};
  let score = 0;
  if (tags["name:en"]) score += 5;
  if (tags.int_name) score += 3;
  if (tags.wikipedia || tags.wikidata) score += 6;
  if (tags.website) score += 2;
  if (tags["addr:street"]) score += 2;
  if (tags.opening_hours) score += 1;
  if (tags.cuisine) score += 1;
  return score;
}

async function fetchOverpassPlaces(cityMeta) {
  const lat = cityMeta.lat;
  const lng = cityMeta.lng;
  const radius = 5000;
  const query = `
[out:json][timeout:12];
(
  nwr(around:${radius},${lat},${lng})["tourism"~"^(attraction|museum|viewpoint|gallery|theme_park)$"]["name"];
  nwr(around:${radius},${lat},${lng})["amenity"="restaurant"]["name:en"];
  nwr(around:${radius},${lat},${lng})["amenity"="cafe"]["name:en"];
  nwr(around:${radius},${lat},${lng})["amenity"="marketplace"]["name"];
  nwr(around:${radius},${lat},${lng})["shop"~"^(mall|department_store)$"]["name"];
);
out center 90;
`.trim();

  let json = null;
  let lastErr = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      json = await fetchJsonWithTimeout(
        endpoint,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
          body: `data=${encodeURIComponent(query)}`,
        },
        15000
      );
      if (json?.elements) break;
    } catch (err) {
      lastErr = err;
    }
  }
  if (!json?.elements) {
    throw lastErr || new Error("Overpass returned no elements");
  }

  const scored = json.elements
    .map((el) => {
      const tags = el.tags || {};
      const name = (tags["name:en"] || tags.int_name || tags.name || "").trim();
      const elLat = el.lat ?? el.center?.lat;
      const elLng = el.lon ?? el.center?.lon;
      const cls = classifyOverpassTags(tags);
      if (!name || !cls || !Number.isFinite(elLat) || !Number.isFinite(elLng)) {
        return null;
      }
      // Prefer Latin-readable names for English UI
      if (!/[a-zA-Z]/.test(name)) return null;
      const streetParts = [tags["addr:housenumber"], tags["addr:street"]]
        .filter(Boolean)
        .join(" ");
      const address = streetParts
        ? `${streetParts}, ${cityMeta.city}, ${cityMeta.country}`
        : `${cityMeta.city}, ${cityMeta.country}`;
      const noteBits = [];
      if (tags.cuisine) noteBits.push(`Cuisine: ${tags.cuisine.replace(/;/g, ", ")}`);
      if (tags.opening_hours && tags.opening_hours.length < 48) {
        noteBits.push(`Hours: ${tags.opening_hours}`);
      }
      return {
        score: scoreOverpassElement(el),
        place: {
          id: `ov-${cityMeta.slug}-${el.type[0]}${el.id}`,
          name,
          address,
          city: cityMeta.city,
          country: cityMeta.country,
          lat: Number(elLat.toFixed(5)),
          lng: Number(elLng.toFixed(5)),
          category: cls.category,
          listCategoryKey: cls.listCategoryKey,
          defaultDurationMinutes: cls.duration,
          ...(noteBits.length > 0 ? { notes: noteBits.join(" · ") } : {}),
          source: "overpass",
        },
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);

  return scored.map((s) => s.place);
}

function balancePlaces(curated, discovered) {
  const result = [];
  const counts = {
    sights: 0,
    restaurants: 0,
    cafes: 0,
    activities: 0,
    shopping: 0,
  };

  // Curated entries always come first and are never dropped
  for (const p of curated) {
    const entry = { ...p, source: p.source || "curated" };
    result.push(entry);
    const key = entry.listCategoryKey || "sights";
    counts[key] = (counts[key] || 0) + 1;
  }

  for (const p of discovered) {
    if (result.length >= MAX_PER_CITY) break;
    const key = p.listCategoryKey || "sights";
    const cap = CATEGORY_CAPS[key] ?? 8;
    if ((counts[key] || 0) >= cap) continue;
    if (isDuplicate(p, result)) continue;
    result.push(p);
    counts[key] = (counts[key] || 0) + 1;
  }

  return result;
}

function readExistingCityFile(slug) {
  const filePath = path.join(OUT_DIR, `${slug}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

async function main() {
  const cities = JSON.parse(fs.readFileSync(CITIES_PATH, "utf8"));
  const overlayPath = path.join(ROOT, "data", "place-overlay.json");
  // Places added, edited or retired through the guide's MCP server
  const curatedAll = mergeOverlay(
    JSON.parse(fs.readFileSync(CURATED_PATH, "utf8")),
    fs.existsSync(overlayPath) ? JSON.parse(fs.readFileSync(overlayPath, "utf8")) : {}
  );

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const curatedByCity = new Map();
  for (const p of curatedAll) {
    const key = normalizeName(p.city);
    if (!curatedByCity.has(key)) curatedByCity.set(key, []);
    curatedByCity.get(key).push(p);
  }

  const nowIso = new Date().toISOString();
  const indexCities = [];
  let updatedCount = 0;

  for (let i = 0; i < cities.length; i++) {
    const cityMeta = cities[i];
    const cityKey = normalizeName(cityMeta.city);
    const curated = curatedByCity.get(cityKey) || [];
    const existingFile = readExistingCityFile(cityMeta.slug);
    const existingDiscovered = (existingFile?.places || []).filter(
      (p) => p.source && p.source !== "curated"
    );

    const isChecked = curated.length >= CHECKED_CITY;
    let discovered = isChecked ? [] : existingDiscovered;
    if (IS_LIVE && !isChecked) {
      const freshWiki = [];
      const freshOverpass = [];
      let liveSucceeded = false;

      try {
        const w = await fetchWikipediaPlaces(cityMeta);
        freshWiki.push(...w);
        liveSucceeded = true;
      } catch (err) {
        console.warn(`[wiki] ${cityMeta.city}: ${err.message}`);
      }

      try {
        const o = await fetchOverpassPlaces(cityMeta);
        freshOverpass.push(...o);
        liveSucceeded = true;
      } catch (err) {
        console.warn(`[overpass] ${cityMeta.city}: ${err.message}`);
      }

      if (liveSucceeded && freshWiki.length + freshOverpass.length > 0) {
        // Interleave new live results, keeping previous discovered items as fallback fill
        discovered = [...freshWiki, ...freshOverpass, ...existingDiscovered];
      } else {
        console.warn(`[keep] ${cityMeta.city}: keeping ${existingDiscovered.length} existing discovered places`);
      }

      if (i < cities.length - 1) {
        await sleep(1200);
      }
    }

    const finalPlaces = balancePlaces(curated, discovered.filter(worthShowing));
    const prevPlacesJson = JSON.stringify(existingFile?.places || []);
    const nextPlacesJson = JSON.stringify(finalPlaces);
    const hasChanged = prevPlacesJson !== nextPlacesJson || !existingFile;
    const updatedAt = hasChanged ? nowIso : existingFile.updatedAt || nowIso;

    const payload = {
      slug: cityMeta.slug,
      city: cityMeta.city,
      country: cityMeta.country,
      currency: cityMeta.currency,
      lat: cityMeta.lat,
      lng: cityMeta.lng,
      updatedAt,
      places: finalPlaces,
    };

    if (hasChanged) {
      fs.writeFileSync(
        path.join(OUT_DIR, `${cityMeta.slug}.json`),
        JSON.stringify(payload, null, 2) + "\n"
      );
      updatedCount++;
    }

    indexCities.push({
      slug: cityMeta.slug,
      city: cityMeta.city,
      country: cityMeta.country,
      count: finalPlaces.length,
      updatedAt,
    });

    if (IS_LIVE) {
      console.log(
        `[${i + 1}/${cities.length}] ${cityMeta.city}: ${finalPlaces.length} places (${curated.length} curated)${hasChanged ? " *updated*" : ""}`
      );
    }
  }

  const indexPath = path.join(OUT_DIR, "index.json");
  const existingIndex = fs.existsSync(indexPath)
    ? JSON.parse(fs.readFileSync(indexPath, "utf8"))
    : null;
  const indexChanged =
    !existingIndex ||
    JSON.stringify(existingIndex.cities) !== JSON.stringify(indexCities);

  const indexPayload = {
    updatedAt: indexChanged ? nowIso : existingIndex.updatedAt,
    cities: indexCities,
  };

  if (indexChanged) {
    fs.writeFileSync(indexPath, JSON.stringify(indexPayload, null, 2) + "\n");
  }

  console.log(
    `Catalog build complete (${IS_LIVE ? "live" : "offline"}): ${cities.length} cities, ${indexCities.reduce((s, c) => s + c.count, 0)} total places, ${updatedCount} city files updated.`
  );
}

main().catch((err) => {
  console.error("Catalog refresh failed:", err);
  process.exit(1);
});
