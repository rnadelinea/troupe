import { cityByName, CITY_META_LIST, normalizeDestinationToken as keyOf } from "@/lib/city-catalog";

/** Where the guide has the most to offer comes first */
const FIRST = [
  "Kyoto", "Osaka", "Tokyo", "Da Nang", "Seoul", "Bangkok", "Singapore", "Taipei",
  "Hanoi", "Nara", "Nagoya", "Takayama", "Hoi An", "Hong Kong",
];
const place = (city: string) => (FIRST.indexOf(city) + 1 || FIRST.length + 1);
const RANKED = [...CITY_META_LIST].sort((a, b) => place(a.city) - place(b.city));

/** The cities already named, and the one still being typed */
function parts(raw: string) {
  const all = raw.split(",").map((s) => s.trim());
  const typing = all.pop() ?? "";
  return cityByName(typing) ? { picked: [...all, typing], typing: "" } : { picked: all, typing };
}

export function suggestCities(raw: string, limit = 12): string[] {
  const { picked, typing } = parts(raw);
  const known = new Set(picked.map((p) => cityByName(p)?.city));
  const rest = RANKED.filter((m) => !known.has(m.city));
  const text = keyOf(typing);
  if (text) {
    return rest
      .filter((m) => [m.city, m.country, ...m.aliases].some((name) => ` ${keyOf(name)}`.includes(` ${text}`)))
      .slice(0, limit)
      .map((m) => m.city);
  }
  // After Kyoto, the rest of Japan is likelier than anywhere else
  const country = cityByName(picked.findLast((p) => cityByName(p)) ?? "")?.country;
  return [...rest.filter((m) => m.country === country), ...rest.filter((m) => m.country !== country)]
    .slice(0, limit)
    .map((m) => m.city);
}

/** What the field holds once a suggestion is tapped, ready for another */
export function addCity(raw: string, city: string): string {
  return [...parts(raw).picked.filter(Boolean), city, ""].join(", ");
}
