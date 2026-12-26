import { normalizeDestinationToken } from "@/lib/city-catalog";
import { photoUrl } from "@/lib/photo-url";

/**
 * Photos checked by eye for catalog places: free ones from Wikimedia Commons, and some from other sites. Those have
 * no free license, so the app can't be sold or carry ads with them in it. An entry with no page was checked too,
 * but no good photo exists, so none is guessed from the web.
 */
export interface PhotoCredit {
  name: string;
  /** A key of data/photos.json */
  path: string;
  /** The site it's from, when it isn't from Commons */
  author?: string;
  license?: string;
  /** The photo's page, with its license and original */
  page?: string;
  /** Where to look when the photo is cropped, as a CSS object-position */
  focus?: string;
}

const key = (name: string) => normalizeDestinationToken(name);
const byName = new Map<string, Array<PhotoCredit & { city: string }>>();
/** Called with each city that place-details.ts loads */
export function addPhotos(city: string, photos: PhotoCredit[]) {
  for (const photo of photos) byName.set(key(photo.name), [...(byName.get(key(photo.name)) ?? []), { ...photo, city }]);
}

export interface CheckedPhoto {
  /** Null when the place was checked and has no good photo */
  url: string | null;
  author?: string;
  license?: string;
  page?: string;
  focus?: string;
}

/** Saved places keep only their name, so that is what a photo is found by. Null until the city's details are here. */
export function checkedPhoto(name: string, city?: string): CheckedPhoto | null {
  const named = byName.get(key(name)) ?? [];
  // Paris and Rome both have a Pantheon: without a city there is no telling which
  const photo = city ? named.find((p) => key(p.city) === key(city)) : named.length === 1 ? named[0] : undefined;
  if (!photo) return null;
  const { author, license, page, focus } = photo;
  return { url: page ? photoUrl(photo.path) : null, author, license, page, focus };
}
