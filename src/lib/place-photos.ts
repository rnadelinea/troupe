import extraJson from "../../data/non-commercial-photos.json";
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
type FoundPhoto = Omit<PlacePhotoCredit, "name"> & { path: string };
const byName = new Map<string, FoundPhoto[]>();
const add = (name: string, photo: FoundPhoto) => byName.set(key(name), [...(byName.get(key(name)) ?? []), photo]);
for (const [id, { name, ...photo }] of Object.entries(PHOTOS)) add(name, { ...photo, path: `places/${id}.webp` });

/** Photos from other sites. They have no free license, so the app can't be sold or carry ads with them in it. */
interface ExtraPhoto {
  name: string;
  city: string;
  file: string;
  /** The site it's from, and its page there */
  source: string;
  page: string;
  /** The place's name before it changed, which saved trips still have */
  formerly?: string;
}
for (const p of Object.values(extraJson as Record<string, ExtraPhoto>)) {
  const photo = { city: p.city, author: p.source, page: p.page, path: `non-commercial-photos/${p.file}` };
  for (const name of [p.name, p.formerly]) if (name) add(name, photo);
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
  return { url: page ? `${base}/${photo.path}` : null, author, license, page, focus };
}
