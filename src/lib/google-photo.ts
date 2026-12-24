import { useEffect, useState } from "react";
import { cloudFetch } from "@/lib/cloud-storage";

export interface GooglePhoto {
  url: string;
  author: string;
  /** The photo on Google Maps */
  page: string;
}

/**
 * A photo from Google for one opened place, for when there is no free one. Only 900 a month are
 * asked for (cloudflare/), so never use this in a list. Not kept: Google's terms don't allow it.
 */
export function useGooglePhoto(place: { name: string; lat: number; lng: number } | null): GooglePhoto | null {
  const query = place
    ? new URLSearchParams({ name: place.name, lat: String(place.lat), lng: String(place.lng) }).toString()
    : "";
  const [found, setFound] = useState<{ query: string; photo: GooglePhoto }>();
  useEffect(() => {
    if (!query) return;
    const stop = new AbortController();
    void cloudFetch(`google-photo?${query}`, { signal: stop.signal })
      .then(async (res) => {
        if (!res?.ok) return;
        const photo = (await res.json()) as GooglePhoto;
        if (!stop.signal.aborted && photo.url?.startsWith("https://")) setFound({ query, photo });
      })
      // Offline, signed out or none left this month: the drawing stays
      .catch(() => {});
    return () => stop.abort();
  }, [query]);
  return found?.query === query ? found.photo : null;
}
