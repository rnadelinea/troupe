import { CITY_META_LIST, resolveCityMeta } from "@/lib/city-catalog";
import { GUIDE, type GuideEntry } from "@/lib/guide";
import type { SharedLink } from "@/types/trip";

export interface ReelClip {
  id: string;
  url: string;
  /** The video itself, where a copy is hosted. Otherwise the reel opens in its own app. */
  videoUrl?: string;
  coverUrl?: string;
  title: string;
  subtitle: string;
  /** Links the group shared lead the feed */
  shared: boolean;
  /** Guide places or tips this video covers */
  guides: GuideEntry[];
}

const REELS_URL = (
  process.env.NEXT_PUBLIC_REELS_URL ||
  `${(process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "")}/reels`
).replace(/\/+$/, "");

/** Which video a link points to, or null when it isn't an Instagram, TikTok or YouTube video. */
export function parseReel(
  raw: string
): Pick<ReelClip, "id" | "videoUrl" | "coverUrl"> | null {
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
      ? { id: `ig-${code}`, videoUrl: `${REELS_URL}/${code}.mp4` }
      : null;
  }
  if (host === "tiktok.com") {
    const id = url.pathname.match(/\/video\/(\d{10,25})/)?.[1];
    return id ? { id: `tt-${id}` } : null;
  }
  if (host === "youtube.com" || host === "youtu.be") {
    const id =
      host === "youtu.be"
        ? url.pathname.slice(1)
        : url.searchParams.get("v") ??
          url.pathname.match(/^\/(?:shorts|embed)\/([\w-]+)/)?.[1];
    return id && /^[\w-]{11}$/.test(id)
      ? { id: `yt-${id}`, coverUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }
      : null;
  }
  return null;
}

const GUIDE_COUNTRY = "Japan";

export function buildReelFeed(links: SharedLink[], cities: string[]): ReelClip[] {
  const clips = new Map<string, ReelClip>();
  for (const link of links) {
    const reel = parseReel(link.url);
    if (!reel || clips.has(reel.id)) continue;
    clips.set(reel.id, {
      ...reel,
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
      const reel = parseReel(url)!;
      const existing = clips.get(reel.id);
      if (existing) {
        existing.guides.push(guide);
        continue;
      }
      clips.set(reel.id, {
        ...reel,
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
