import { detectCountryForCities } from "@/lib/city-catalog";

export const THEME_KEY = "troupe_theme_v1";

/** Countries with their own ink and printed scene. */
export type SceneTheme = "japan" | "vietnam" | "korea";

export function sceneFor(cities: string[]): SceneTheme | null {
  const country = detectCountryForCities(cities) ?? "";
  if (/japan/i.test(country)) return "japan";
  if (/viet\s*nam/i.test(country)) return "vietnam";
  if (/korea/i.test(country)) return "korea";
  return null;
}
