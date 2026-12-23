import { detectCountryForCities } from "@/lib/city-catalog";

export const THEME_KEY = "troupe_theme_v1";

/** Countries whose flag colours the header */
export type SceneTheme =
  | "japan"
  | "vietnam"
  | "korea"
  | "taiwan"
  | "thailand"
  | "singapore"
  | "hongkong"
  | "philippines";

export function sceneFor(cities: string[]): SceneTheme | null {
  // Places the guide has no list for still belong to their country
  const named = cities.join(" ");
  const country =
    detectCountryForCities(cities) ??
    (/jeju|seogwipo|incheon|gyeongju|jeonju|gangneung|sokcho|daegu|suwon/i.test(named)
      ? "Korea"
      : /ha ?giang|can tho|mui ne|phong nha|cat ba|vung tau|con dao/i.test(named)
        ? "Vietnam"
        : "");
  if (/japan/i.test(country)) return "japan";
  if (/viet\s*nam/i.test(country)) return "vietnam";
  if (/korea/i.test(country)) return "korea";
  if (/taiwan/i.test(country)) return "taiwan";
  if (/thailand/i.test(country)) return "thailand";
  if (/singapore/i.test(country)) return "singapore";
  if (/hong\s*kong/i.test(country)) return "hongkong";
  if (/philippines/i.test(country)) return "philippines";
  return null;
}
