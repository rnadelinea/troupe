import { lookUpReel } from "@/lib/cloud-storage";
import { parseReel, titleFromCaption } from "@/lib/reels";

export interface FoundReel {
  /** The full link when a short one was given, which is what a cover needs */
  url: string;
  /** Empty when it couldn't be found */
  title: string;
  /** Its cover as a data: URL, when the app's own embed can't be counted on for one */
  cover?: string;
}

/** YouTube tells anyone a video's title. The storage Worker reads the other apps' captions. */
export async function findReel(url: string): Promise<FoundReel> {
  if (!parseReel(url)?.id.startsWith("yt-")) {
    const found = await lookUpReel(url);
    return {
      url: found && parseReel(found.url) ? found.url : url,
      title: titleFromCaption(found?.caption ?? ""),
      cover: found?.cover,
    };
  }
  try {
    const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(4000),
    });
    return { url, title: res.ok ? String((await res.json()).title ?? "") : "" };
  } catch {
    return { url, title: "" };
  }
}
