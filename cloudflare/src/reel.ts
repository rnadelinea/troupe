// Finds a video's caption and cover, which Instagram, TikTok and Facebook don't let another site's page read.

/** The only sites it ever asks, also after a redirect */
const HOSTS = /^(?:(?:www|m|web|vm|vt)\.)?(?:instagram|tiktok|facebook)\.com$|^fb\.watch$/;
const MAX_HOPS = 4;
/** TikTok's video is about 450 KB into its page */
const MAX_READ = 1_500_000;
const MAX_CAPTION = 600;
/** Where TikTok and Facebook keep their covers */
const COVER_HOSTS = /\.(?:tiktokcdn(?:-eu|-us)?\.com|fbcdn\.net)$/;
const MAX_COVER = 600_000;
/** The title waits for the cover, so a slow one is left out */
const COVER_MS = 1500;

interface Video {
  /** Its full link */
  url: string;
  look: (signal: AbortSignal) => Promise<Look>;
}
interface Look {
  caption: string;
  /** The address of its cover, from the apps whose own embed doesn't show it on a phone */
  cover?: string;
  /** What the site answered, for the log */
  status: number;
  /** TikTok's own reason for not showing a video, such as the country asking */
  code?: number;
}

const ask = (url: string, signal: AbortSignal) =>
  fetch(url, { redirect: "manual", signal, headers: { "User-Agent": "TroupeBot/1.0", "Accept-Language": "en" } });

/** The link, if it's to a site this may ask */
export function allowedLink(raw: string, base?: string): URL | null {
  try {
    const url = new URL(raw, base);
    if (url.protocol === "http:") url.protocol = "https:";
    return url.protocol === "https:" && !url.port && !url.username && !url.password && HOSTS.test(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

/** A cover as a data: URL, so the app can keep it. The addresses these sites give stop working after a day or two. */
export async function coverImage(address: string, signal: AbortSignal): Promise<string | undefined> {
  const url = new URL(address);
  if (url.protocol !== "https:" || url.port || url.username || url.password || !COVER_HOSTS.test(url.hostname)) return;
  const res = await fetch(url, { redirect: "manual", signal });
  const type = res.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!res.ok || !res.body || !/^image\/(?:jpeg|webp|png)$/.test(type) || Number(res.headers.get("Content-Length")) > MAX_COVER) {
    await res.body?.cancel();
    return;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_COVER) return;
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (!total) return;
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${type};base64,${btoa(text)}`;
}

/** What follows `mark` in a page, without keeping the rest of it */
async function after(res: Response, mark: string, length: number): Promise<string> {
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    return "";
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  let found = false;
  try {
    for (let read = 0; read < MAX_READ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      read += value.length;
      text += value;
      if (!found) {
        const at = text.indexOf(mark);
        found = at >= 0;
        // The mark may be split between two pieces
        text = text.slice(found ? at + mark.length : 1 - mark.length);
      }
      if (found && text.length >= length) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return found ? text.slice(0, length) : "";
}

const NAMED: Record<string, string> = { amp: "&", quot: '"', lt: "<", gt: ">", apos: "'", nbsp: " " };
function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>|<\/p>/g, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
      if (name) return NAMED[name] ?? all;
      const code = hex ? parseInt(hex, 16) : +dec;
      return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });
}

function videoAt({ hostname, pathname, searchParams }: URL): Video | null {
  if (hostname.endsWith("instagram.com")) {
    const code = pathname.match(/^\/(?:(?!share\/)[\w.]+\/)?(?:p|reels?|tv)\/([\w-]{8,15})\/?$/)?.[1];
    if (!code) return null;
    const url = `https://www.instagram.com/reel/${code}/`;
    return {
      url,
      look: async (signal) => {
        const res = await ask(`https://www.instagram.com/api/v1/oembed/?url=${encodeURIComponent(url)}`, signal);
        // Asked too often, it sends its sign-in page instead
        const found = res.ok ? await res.json<{ title?: unknown }>().catch(() => null) : null;
        return { caption: typeof found?.title === "string" ? found.title : "", status: res.status };
      },
    };
  }
  if (hostname.endsWith("tiktok.com")) {
    const [, who, id] = pathname.match(/^\/(@[\w.-]*)\/video\/(\d{10,25})\/?$/) ?? [];
    if (!id) return null;
    const url = `https://www.tiktok.com/${who}/video/${id}`;
    return {
      url,
      look: async (signal) => {
        const res = await ask(url, signal);
        const page = await after(res, '"webapp.video-detail":', 9000);
        const text = page.split(`"id":"${id}","desc":"`)[1] ?? "";
        const quoted = (part?: string) => {
          if (!part) return "";
          try {
            return JSON.parse(`"${part}"`) as string;
          } catch {
            return "";
          }
        };
        return {
          caption: quoted(text.match(/^(?:[^"\\]|\\.)*(?=")/)?.[0]),
          cover: quoted(text.match(/"cover":"((?:[^"\\]|\\.)+)"/)?.[1]) || undefined,
          status: res.status,
          // 0 when the page has nothing about the video at all
          code: text ? undefined : Number(page.match(/^\{"statusCode":(\d+)/)?.[1] ?? 0),
        };
      },
    };
  }
  if (hostname.endsWith("facebook.com")) {
    const reel = pathname.match(/^\/reels?\/(\d{8,20})\/?$/)?.[1];
    const id =
      reel ??
      (/^\/(?:watch(?:\/live)?\/?|video\.php)$/.test(pathname)
        ? searchParams.get("v")
        : pathname.match(/^\/[^/]+\/videos\/(?:[^/]+\/)?(\d+)\/?$/)?.[1]);
    if (!id || !/^\d{8,20}$/.test(id)) return null;
    const url = `https://www.facebook.com/${reel ? `reel/${id}` : `watch/?v=${id}`}`;
    return {
      url,
      look: async (signal) => {
        const embed = `https://www.facebook.com/plugins/video.php?show_text=true&href=${encodeURIComponent(url)}`;
        const res = await ask(embed, signal);
        const text = await after(res, "<body", 150_000);
        const post = text.split('data-testid="post_message"')[1] ?? "";
        return {
          caption: plainText(post.slice(post.indexOf(">") + 1).split("</p></div>")[0]),
          // t15 are frames of videos. The rest are people's own photos
          cover: plainText(text.match(/<img[^>]* src="(https:\/\/[^"]+\.fbcdn\.net\/v\/t15\.[^"]+)"/)?.[1] ?? "") || undefined,
          status: res.status,
        };
      },
    };
  }
  return null;
}

/** Where a page that isn't a video sends people: on by itself, by way of signing in, or only in its own details */
async function onward(res: Response, from: string): Promise<URL | null> {
  const to = res.headers.get("Location");
  if (to) {
    await res.body?.cancel();
    const next = allowedLink(to, from);
    // Some countries are asked to sign in first, with the video as where to go after
    const later = next && ["next", "u"].map((key) => allowedLink(next.searchParams.get(key) ?? "")).find((url) => url && videoAt(url));
    return later || next;
  }
  const text = await after(res, "<head", 200_000);
  const named =
    text.match(/<meta[^>]*property="og:url"[^>]*content="([^"]+)"/)?.[1] ??
    text.match(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/)?.[1];
  const next = named ? allowedLink(plainText(named)) : null;
  return next && videoAt(next) ? next : null;
}

export interface FoundReel {
  url: string;
  caption: string;
  cover?: string;
}

/** Null when the link leads to no video. A video without a caption has an empty one. */
export async function lookUpReel(link: URL, signal: AbortSignal): Promise<FoundReel | null> {
  // Which site and what it answered, never whose link or which video
  const miss = (what: string, details: object) =>
    console.warn(JSON.stringify({ message: what, site: link.hostname, ...details }));
  let at: URL | null = link;
  let status = 0;
  let hop = 0;
  let page = "";
  for (; at && hop <= MAX_HOPS; hop++) {
    const video = videoAt(at);
    if (video) {
      // Whatever goes wrong, the full link is still worth having
      const found: Look = await video.look(signal).catch(() => ({ caption: "", status: 0 }));
      if (!found.caption) miss("No caption", { status: found.status, code: found.code, hop });
      const cover = found.cover ? await coverImage(found.cover, AbortSignal.any([signal, AbortSignal.timeout(COVER_MS)])).catch(() => undefined) : undefined;
      return { url: video.url, caption: found.caption.slice(0, MAX_CAPTION).trim(), ...(cover && { cover }) };
    }
    // Such as "login ?next", so no video or person is in it
    page = `${at.pathname.split("/")[1]} ?${[...at.searchParams.keys()].join()}`;
    const res: Response = await ask(at.href, signal);
    status = res.status;
    at = await onward(res, at.href);
  }
  miss("No video", { status, hop, page });
  return null;
}
