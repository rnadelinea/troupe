import { resolveCityMeta } from "@/lib/city-catalog";
import type { Spot } from "@/lib/day-route";
import type { RideMode } from "@/lib/ride";
import { getEffectiveField, type SavedPlace } from "@/types/trip";

/** Links that open directions in a map app. They're plain links, not an API: no key, no bill and no limit to run into. */

export interface MapEnd {
  name: string;
  spot?: Spot;
  /** What a map knows it by. Left out when the name could be anything, as a map would then find some other place */
  known?: string;
}

/** Sold as an outing, not a place with a pin of its own */
const OUTING = /\b(tours?|cruises?|transfers?|pass|tickets?|class|show|rental)\b|→/i;

/** What to look a saved place up by, unless someone typed its name or moved it */
export function knownAs(place: SavedPlace | undefined): string | undefined {
  const at = place && getEffectiveField(place.location);
  if (!at || place.location.isOverridden || place.location.source === "manual" || OUTING.test(`${place.name} ${at.address}`)) return undefined;
  // Klook's own listings are named like adverts. The guide's places can be sold there too
  if (place.location.source === "klook" && !place.guideId) return undefined;
  // Google gives no directions at all for a name it can't find. It knows sights, but small restaurants need an address,
  // and OpenStreetMap's are often closed or under another name
  if (place.category === "food" && (!/\d/.test(at.address) || place.location.sourceLabel === "OpenStreetMap")) return undefined;
  return at.address.toLowerCase().startsWith(place.name.toLowerCase()) ? at.address : `${place.name}, ${at.address || at.city}`;
}

/** What to ask Google for: the name, so it opens the place itself, or else the exact spot. The app reads nothing but these */
export const googleStop = ({ spot, known }: { spot: Spot; known?: string }) => known ?? `${spot.lat},${spot.lng}`;

export interface MapLink {
  app: "Google Maps" | "Naver Map";
  href: string;
  /** What to ask the app itself, for one whose website doesn't go straight to it on a phone */
  inApp?: string;
}

const inKorea = (city: string) => resolveCityMeta(city)?.country === "South Korea";

/** What to ask Google for. In Korea it only knows trains and buses, and says so instead of showing a walk or a drive */
export const googleMode = (mode: RideMode, city: string) =>
  inKorea(city) ? "transit" : mode === "car" ? "driving" : mode === "walk" ? "walking" : "transit";

function google(from: MapEnd, to: MapEnd, mode: RideMode, city: string): MapLink {
  // The country is enough to tell stations apart. The day's city could be wrong for either end
  const country = resolveCityMeta(city)?.country;
  const at = ({ name, spot, known }: MapEnd) => spot ? googleStop({ spot, known }) : country ? `${name}, ${country}` : name;
  return {
    app: "Google Maps",
    href: `https://www.google.com/maps/dir/?${new URLSearchParams({
      api: "1", hl: "en", origin: at(from), destination: at(to), travelmode: googleMode(mode, city),
    })}`,
  };
}

/** Its website, for computers and phones without the app. Naver wants to know who is asking the app, so `appname` is a must */
function naver(from: MapEnd & { spot: Spot }, to: MapEnd & { spot: Spot }, mode: RideMode): MapLink {
  // Commas and slashes separate the parts of the address
  const at = ({ name, spot }: MapEnd & { spot: Spot }) =>
    `${spot.lng},${spot.lat},${encodeURIComponent(name.replace(/[\s,/]+/g, " ").trim())},,`;
  const [there, inApp] = mode === "car" ? ["car", "car"] : mode === "walk" ? ["walk", "walk"] : ["transit", "public"];
  const asked = {
    slat: from.spot.lat, slng: from.spot.lng, sname: from.name, dlat: to.spot.lat, dlng: to.spot.lng, dname: to.name,
    appname: "https://rnadelinea.github.io/troupe/",
  };
  return {
    app: "Naver Map",
    href: `https://map.naver.com/p/directions/${at(from)}/${at(to)}/-/${there}`,
    // Not URLSearchParams, whose + for a space would show up in the names
    inApp: `route/${inApp}?${Object.entries(asked).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&")}`,
  };
}

const placed = (end: MapEnd): end is MapEnd & { spot: Spot } => Boolean(end.spot);

/** Google everywhere, and Naver as well in Korea. Naver needs to know exactly where both ends are */
export function mapLinks(from: MapEnd, to: MapEnd, mode: RideMode, city: string): MapLink[] {
  const byGoogle = google(from, to, mode, city);
  if (!inKorea(city) || !placed(from) || !placed(to)) return [byGoogle];
  const byNaver = naver(from, to, mode);
  // Google can't route a car there
  return mode === "car" ? [byNaver] : [byGoogle, byNaver];
}

/**
 * The link that opens the app on this phone, or null to use the website. Android goes to the website by itself without
 * the app. An iPhone only shows an error, so `mayFail` says to go there after it.
 */
export function appLink({ href, inApp }: MapLink, { userAgent, maxTouchPoints }: Pick<Navigator, "userAgent" | "maxTouchPoints">) {
  if (!inApp) return null;
  if (/Android/.test(userAgent)) {
    return {
      href: `intent://${inApp}#Intent;scheme=nmap;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;` +
        `package=com.nhn.android.nmap;S.browser_fallback_url=${encodeURIComponent(href)};end`,
      mayFail: false,
    };
  }
  // An iPad says it's a Mac, but no Mac has a touchscreen
  const apple = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  return apple ? { href: `nmap://${inApp}`, mayFail: true } : null;
}
