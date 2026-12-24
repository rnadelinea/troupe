import photosJson from "../../data/place-photos.json";
import { normalizeDestinationToken } from "@/lib/city-catalog";

/**
 * Photos checked by eye for catalog places, from Wikimedia Commons.
 * The picture is public/places/<catalog id>.webp. An entry with no author was
 * checked too, but no good photo exists, so none is guessed from the web.
 */
interface PlacePhotoCredit {
  name: string;
  city: string;
  author?: string;
  license?: string;
  /** The photo's page, with its license and original */
  page?: string;
  /** Where to look when the photo is cropped, as a CSS object-position */
  focus?: string;
}

const PHOTOS = photosJson as Record<string, PlacePhotoCredit>;
const key = (name: string) => normalizeDestinationToken(name);
const byName = new Map<string, (PlacePhotoCredit & { id: string })[]>();
for (const [id, photo] of Object.entries(PHOTOS)) {
  byName.set(key(photo.name), [...(byName.get(key(photo.name)) ?? []), { id, ...photo }]);
}

export interface CheckedPhoto {
  /** Null when the place was checked and has no good photo */
  url: string | null;
  author?: string;
  license?: string;
  page?: string;
  focus?: string;
}

/** Saved places keep only their name, so that is what a photo is found by. */
export function checkedPhoto(name: string, city?: string): CheckedPhoto | null {
  const named = byName.get(key(name)) ?? [];
  // Paris and Rome both have a Pantheon: without a city there is no telling which
  const photo = city ? named.find((p) => key(p.city) === key(city)) : named.length === 1 ? named[0] : undefined;
  if (!photo) return null;
  const base = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");
  const { author, license, page, focus } = photo;
  return { url: page ? `${base}/places/${photo.id}.webp` : null, author, license, page, focus };
}
