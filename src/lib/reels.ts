import { CITY_META_LIST, resolveCityMeta } from "@/lib/city-catalog";
import { GUIDE, type GuideEntry } from "@/lib/guide";
import type { SharedLink } from "@/types/trip";

export interface ReelClip {
  id: string;
  url: string;
  embedUrl: string;
  title: string;
  subtitle: string;
  /** Links the group shared lead the feed */
  shared: boolean;
  /** Guide places or tips this video covers */
  guides: GuideEntry[];
}

/** The platform's own player, or null for a link that can't be embedded. */
export function toEmbed(raw: string): { id: string; embedUrl: string } | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./, "");
  if (host === "instagram.com") {
    const code = url.pathname.match(
      /^\/(?:(?!share\/)[\w.]+\/)?(?:p|reels?|tv)\/([\w-]{8,15})\/?$/
    )?.[1];
    return code
      ? { id: `ig-${code}`, embedUrl: `https://www.instagram.com/p/${code}/embed/` }
      : null;
  }
  if (host === "tiktok.com") {
    const id = url.pathname.match(/\/video\/(\d{10,25})/)?.[1];
    return id
      ? { id: `tt-${id}`, embedUrl: `https://www.tiktok.com/embed/v2/${id}` }
      : null;
  }
  if (host === "youtube.com" || host === "youtu.be") {
    const id =
      host === "youtu.be"
        ? url.pathname.slice(1)
        : url.searchParams.get("v") ??
          url.pathname.match(/^\/(?:shorts|embed)\/([\w-]+)/)?.[1];
    return id && /^[\w-]{11}$/.test(id)
      ? { id: `yt-${id}`, embedUrl: `https://www.youtube-nocookie.com/embed/${id}` }
      : null;
  }
  return null;
}

const GUIDE_COUNTRY = "Japan";

export function buildReelFeed(links: SharedLink[], cities: string[]): ReelClip[] {
  const clips = new Map<string, ReelClip>();
  for (const link of links) {
    const embed = toEmbed(link.url);
    if (!embed || clips.has(embed.id)) continue;
    clips.set(embed.id, {
      ...embed,
      url: link.url,
      title: link.title,
      subtitle: link.note ?? "",
      shared: true,
      guides: [],
    });
  }

  const metas = cities.map((c) => resolveCityMeta(c)).filter((m) => m !== null);
  const visiting = new Set(metas.map((m) => m.city));
  const inCountry = metas.some((m) => m.country === GUIDE_COUNTRY);
  const known = new Set(CITY_META_LIST.map((m) => m.city));

  for (const guide of GUIDE) {
    // Tips such as "Osaka ↔ Kyoto" aren't tied to one city
    const relevant = known.has(guide.city) && !guide.tip ? visiting.has(guide.city) : inCountry;
    if (!relevant) continue;
    for (const code of guide.reels ?? []) {
      const url = `https://www.instagram.com/p/${code}/`;
      const embed = toEmbed(url)!;
      const existing = clips.get(embed.id);
      if (existing) {
        existing.guides.push(guide);
        continue;
      }
      clips.set(embed.id, {
        ...embed,
        url,
        title: guide.name,
        subtitle: guide.creator ?? "",
        shared: false,
        guides: [guide],
      });
    }
  }
  return [...clips.values()];
}
