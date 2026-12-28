import { CITY_META_LIST, resolveCityMeta } from "@/lib/city-catalog";
import { GUIDE, type GuideEntry } from "@/lib/guide";
import type { ImageAttachment, SharedLink } from "@/types/trip";

export interface ReelClip {
  id: string;
  url: string;
  /** The video's own cover, from the apps that give out a picture */
  coverUrl?: string;
  /** The app's own embed, which shows the cover, from the apps that don't */
  embedUrl?: string;
  title: string;
  subtitle: string;
  /** Links the group shared lead the feed */
  shared: boolean;
  /** Who in the group shared it */
  sharedBy?: string;
  /** The cover kept with the trip */
  cover?: ImageAttachment;
  /** Guide places or tips this video covers */
  guides: GuideEntry[];
}

/** Instagram shows an error in place of these, so the place's photo stays. Checked 2026-12-26 */
const NO_COVER = new Set(["Dg9zymbvg5u"]);

/** Which video a link points to, or null when it isn't an Instagram, TikTok, YouTube or Facebook video. */
export function parseReel(
  raw: string
): Pick<ReelClip, "id" | "coverUrl" | "embedUrl"> | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  // It becomes a link, so "javascript://instagram.com/…" must not pass for one
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.replace(/^(www|m|web)\./, "");
  if (host === "instagram.com") {
    const code = url.pathname.match(
      /^\/(?:(?!share\/)[\w.]+\/)?(?:p|reels?|tv)\/([\w-]{8,15})\/?$/
    )?.[1];
    // What Instagram's Share button may copy, which doesn't say which video
    const short = url.pathname.match(/^\/share\/(?:(?:reel|p)\/)?([\w-]{8,20})\/?$/)?.[1];
    if (short) return { id: `ig-${short}` };
    return code
      ? { id: `ig-${code}`, ...(NO_COVER.has(code) ? {} : { embedUrl: `https://www.instagram.com/p/${code}/embed/` }) }
      : null;
  }
  if (host === "vm.tiktok.com" || host === "vt.tiktok.com") {
    // What TikTok's Share button copies. It doesn't say which video, so there is no embed
    const code = url.pathname.match(/^\/(\w{6,15})\/?$/)?.[1];
    return code ? { id: `tt-${code}` } : null;
  }
  if (host === "tiktok.com") {
    const short = url.pathname.match(/^\/t\/(\w{6,15})\/?$/)?.[1];
    if (short) return { id: `tt-${short}` };
    const id = url.pathname.match(/\/video\/(\d{10,25})/)?.[1];
    return id
      ? { id: `tt-${id}`, embedUrl: `https://www.tiktok.com/player/v1/${id}?controls=0&description=0&music_info=0&rel=0` }
      : null;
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
  if (host === "fb.watch") {
    const code = url.pathname.match(/^\/([\w-]{6,20})\/?$/)?.[1];
    return code ? { id: `fb-${code}` } : null;
  }
  if (host === "facebook.com") {
    // What Facebook's Share button copies. It doesn't say which video, so there is no embed
    const short = url.pathname.match(/^\/share\/(?:[rv]\/)?([\w-]{6,20})\/?$/)?.[1];
    if (short) return { id: `fb-${short}` };
    const reel = url.pathname.match(/^\/reels?\/(\d{8,20})\/?$/)?.[1];
    if (reel) {
      const href = encodeURIComponent(`https://www.facebook.com/reel/${reel}`);
      return { id: `fb-${reel}`, embedUrl: `https://www.facebook.com/plugins/video.php?href=${href}&show_text=false` };
    }
    // Often wider than tall, which leaves most of the embed empty
    const id = /^\/(?:watch(?:\/live)?\/?|video\.php)$/.test(url.pathname)
      ? url.searchParams.get("v")
      : url.pathname.match(/^\/[^/]+\/videos\/(?:[^/]+\/)?(\d+)\/?$/)?.[1];
    return id && /^\d{8,20}$/.test(id) ? { id: `fb-${id}` } : null;
  }
  return null;
}

/** The link inside whatever an app's Share button copied, words and all. */
export function linkIn(text: string): string {
  const found = text.match(/https?:\/\/[^\s<>"]+/i)?.[0] ?? text.trim();
  const link = found.replace(/[).,!]+$/, "");
  return !link || /^https?:\/\//i.test(link) ? link : `https://${link}`;
}

const TITLE_MAX = 70;

/** The first line of a caption that says something, short enough for a title. */
export function titleFromCaption(caption: string): string {
  for (const raw of caption.split("\n")) {
    const line = raw
      .replace(/[#＃][\p{L}\p{M}\p{N}_]+/gu, "")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/\s+/g, " ")
      .replace(/^[\s\-–—•.|]+|[\s\-–—•|]+$/g, "");
    // "📍 Location:" only announces the next line
    if (/[:：]$/.test(line) || (line.match(/\p{L}/gu)?.length ?? 0) < 3) continue;
    if (line.length <= TITLE_MAX) return line;
    const sentence = line.match(/^.{12,}?[.!?。！？](?=\s|$)/u)?.[0];
    if (sentence && sentence.length <= TITLE_MAX) return sentence;
    // By character, so an emoji isn't cut in half
    const cut = [...line].slice(0, TITLE_MAX - 1).join("");
    return `${cut.replace(/\s+\S*$/, "").replace(/[\s,;:\-–—]+$/, "")}…`;
  }
  return "";
}

const APPS: Record<string, string> = { ig: "Instagram reel", tt: "TikTok", yt: "YouTube video", fb: "Facebook video" };

/** Which app a video is on, such as "TikTok" */
export const reelApp = (url: string) => APPS[parseReel(url)?.id.slice(0, 2) ?? ""] ?? "Reel";

/** What a reel is called when nobody typed a title and its own couldn't be found. */
export function plainReelTitle(url: string): string {
  const app = reelApp(url);
  const creator = app === "TikTok" ? new URL(url).pathname.match(/^\/(@[\w.-]+)\/video\//)?.[1] : undefined;
  return creator ? `${app} by ${creator}` : app;
}

const GUIDE_COUNTRY = "Japan";

/** What every reel without a title was once called */
const OLD_TITLE = "Shared reel";

export function buildReelFeed(
  links: SharedLink[],
  cities: string[],
  nameOf?: (memberId: string) => string | undefined
): ReelClip[] {
  const clips = new Map<string, ReelClip>();
  for (const link of links) {
    const reel = parseReel(link.url);
    if (!reel || clips.has(reel.id)) continue;
    clips.set(reel.id, {
      ...reel,
      url: link.url,
      title: link.title === OLD_TITLE ? plainReelTitle(link.url) : link.title,
      subtitle: link.note ?? "",
      shared: true,
      sharedBy: nameOf?.(link.addedBy),
      cover: link.cover,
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
