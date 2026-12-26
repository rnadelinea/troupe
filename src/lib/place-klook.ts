import linked from "../../data/place-klook.json";
import { normalizeDestinationToken } from "@/lib/city-catalog";

export interface KlookOption {
  label: string;
  url: string;
  usd?: number;
  rating?: string;
  reviews?: string;
}

/** When the prices and ratings were read off Klook */
export const KLOOK_CHECKED = linked.collected;

const OPTIONS = new Map<string, KlookOption[]>();
/** Called with each city that place-details.ts loads */
export function addKlook(places: Record<string, KlookOption[]>) {
  for (const [name, options] of Object.entries(places)) OPTIONS.set(normalizeDestinationToken(name), options);
}
const NONE: KlookOption[] = [];

/**
 * What can be booked for a place, best first. Give every name it may go by,
 * and its own Klook link, which stands in when none were matched to it.
 */
export function klookOptions(names: Array<string | undefined>, url?: string): KlookOption[] {
  for (const name of names) {
    const options = name && OPTIONS.get(normalizeDestinationToken(name));
    if (options) return options;
  }
  return url && /^https:\/\/(?:[\w-]+\.)*klook\.com\//i.test(url) ? [{ label: "Booking page", url }] : NONE;
}

/** The ticket that gets you in. A tour or a table costs more than the place does, so those don't count. */
export function klookEntry(options: KlookOption[]): KlookOption | undefined {
  return options.find((o) => o.usd && /^(entry|admission|observatory|one-day) ticket$/i.test(o.label));
}
