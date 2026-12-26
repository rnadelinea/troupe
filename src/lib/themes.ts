import { resolveCityMeta } from "@/lib/city-catalog";
import type { PlaceSearchResult } from "@/lib/client-services";

/** What people browse for, in the order Explore shows it */
export const THEMES = [
  { id: "food", label: "Food", art: "Ramen" },
  { id: "temple", label: "Temples", art: "Temple" },
  { id: "church", label: "Churches", art: "Church" },
  { id: "fun", label: "Theme parks", art: "Ferris wheel" },
  { id: "cafe", label: "Cafes", art: "Coffee" },
  { id: "onsen", label: "Hot springs", art: "Hot spring" },
  { id: "castle", label: "Castles", art: "Wakayama Castle" },
  { id: "animals", label: "Animals", art: "Capybara" },
  { id: "nature", label: "Nature", art: "Bamboo" },
  { id: "shops", label: "Shopping", art: "Shopping street" },
  { id: "shrine", label: "Shrines", art: "Torii shrine" },
  { id: "landmark", label: "Landmarks", art: "Arc de Triomphe" },
  { id: "view", label: "Views", art: "Tower" },
  { id: "street", label: "Old streets", art: "Sanmachi" },
  { id: "museum", label: "Museums", art: "Museum" },
  { id: "show", label: "Shows", art: "Water puppet" },
  { id: "mosque", label: "Mosques", art: "Mosque" },
] as const;
export type Theme = (typeof THEMES)[number]["id"];

/** The same kinds in Korea's own words and pictures */
const KOREA: Partial<Record<Theme, { label?: string; art: string }>> = {
  food: { art: "Bibimbap" },
  temple: { art: "Bulguksa Temple" },
  onsen: { label: "Spas", art: "Jjimjilbang" },
  castle: { label: "Royal sites", art: "Changdeokgung Palace" },
  nature: { art: "Seongsan Ilchulbong" },
  shops: { art: "Olive Young" },
  view: { art: "83 Tower" },
  street: { art: "Jeonju Hanok Village" },
  show: { art: "Nanta" },
};
export function themesFor(items: Array<Pick<PlaceSearchResult, "city">>) {
  const cities = [...new Set(items.map((i) => i.city))];
  const korean = cities.length > 0 && cities.every((c) => resolveCityMeta(c)?.country === "South Korea");
  return THEMES.map((t) => (korean ? { ...t, ...KOREA[t.id] } : t));
}

/** Finer kinds in the catalog that share a row here */
const SHARED: Record<string, Theme> = {
  garden: "nature",
  beach: "nature",
  market: "shops",
  themepark: "fun",
  ride: "show",
};
const IDS = new Set<string>(THEMES.map((t) => t.id));

const BY_NAME: Array<[RegExp, Theme]> = [
  [/universal|disney|teamlab|theme park|vinwonders|sun world|ba na|legoland|round ?1|spo-?cha|snow park|ski\b|valley|hakodateyama/i, "fun"],
  [/aquarium|\bzoo\b|safari|monkey|elephant|nara park|kaiyukan/i, "animals"],
  [/onsen|hot spring|\bspa\b|mud bath|\byu\b/i, "onsen"],
  [/museum|galler/i, "museum"],
  [/show|theat|puppet|cruise|\bride\b|\bboat|cable car|dances/i, "show"],
  [/castle|citadel|palace|fort\b|jinya|imperial/i, "castle"],
  [/taisha|shrine|jingu/i, "shrine"],
  [/cathedral|church|basilica|chapel|abbey/i, "church"],
  [/mosque|masjid/i, "mosque"],
  [/temple|pagoda|-ji\b|-dera\b|-in\b|kannon|sanctuary/i, "temple"],
  [/tower|observ|sky\b|skytree|viewpoint|\bpeak\b|\bbridge\b|\bwheel\b|lotte center/i, "view"],
  [/market|mall|shopping|outlet/i, "shops"],
  [/beach|island|bay\b|falls|waterfall|mountain|mount\b|\bmt\b|cave|gorge|forest|garden|park\b|lake|river|bamboo|valley|pass\b|hill/i, "nature"],
  [/old (town|quarter)|ancient town|street|village|district|gion|quarter/i, "street"],
];

export function themeOf(item: Pick<PlaceSearchResult, "name" | "listCategoryKey" | "theme">): Theme {
  if (item.theme) {
    if (IDS.has(item.theme)) return item.theme as Theme;
    if (SHARED[item.theme]) return SHARED[item.theme];
  }
  if (item.listCategoryKey === "restaurants") return "food";
  if (item.listCategoryKey === "cafes") return "cafe";
  if (item.listCategoryKey === "shopping") return "shops";
  return BY_NAME.find(([test]) => test.test(item.name))?.[1] ??
    (item.listCategoryKey === "activities" ? "show" : "landmark");
}
