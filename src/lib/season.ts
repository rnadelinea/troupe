import { resolveCityMeta } from "@/lib/city-catalog";

/** Runs in the page's head, so the startup screen has its season before the first paint. December starts winter */
export const SEASON_SCRIPT = `document.documentElement.dataset.season=["winter","spring","summer","autumn"][Math.floor((new Date().getMonth()+1)%12/3)]`;

/** "mild" is a winter without snow. The tropics have "sunny" and "rainy" in place of the four */
export type Season = "winter" | "mild" | "spring" | "summer" | "autumn" | "sunny" | "rainy";

/** The wet months of each place in the tropics, by city or airport. They differ within a country: central Vietnam's are in autumn */
const RAINY: [places: string, months: number[]][] = [
  ["bangkok chiang-mai phuket BKK DMK CNX HKT", [5, 6, 7, 8, 9, 10]],
  ["ho-chi-minh-city phu-quoc da-lat SGN PQC DLI", [5, 6, 7, 8, 9, 10, 11]],
  ["da-nang hoi-an hue nha-trang DAD HUI CXR", [9, 10, 11, 12]],
  ["manila baguio boracay el-nido MNL CRK KLO MPH ILO PPS", [6, 7, 8, 9, 10]],
  ["cebu bohol CEB TAG DVO", [6, 7, 8, 9, 10, 11, 12]],
  ["siargao IAO", [11, 12, 1, 2, 3]],
  ["kuala-lumpur KUL", [3, 4, 10, 11]],
  ["singapore SIN", [11, 12, 1]],
  ["bali DPS", [11, 12, 1, 2, 3]],
  ["kaohsiung KHH", [5, 6, 7, 8, 9]],
];
const WET = new Map(RAINY.flatMap(([places, months]) => places.split(" ").map((place) => [place, months] as const)));
const SOUTHERN = new Set("sydney melbourne SYD MEL".split(" "));
const SNOWLESS = new Set(
  "hong-kong macau taipei hanoi ninh-binh sydney melbourne rome barcelona HKG MFM TPE TSA HAN SYD MEL FCO BCN OKA".split(" ")
);

/** The season in a city, or at an airport by its code, on a date */
export function seasonAt(date: string, where?: string): Season {
  const code = where?.trim().toUpperCase() ?? "";
  const place = /^[A-Z]{3}$/.test(code) ? code : resolveCityMeta(where)?.slug ?? "";
  const month = Number(date.slice(5, 7)) || new Date().getMonth() + 1;
  const wet = WET.get(place);
  if (wet) return wet.includes(month) ? "rainy" : "sunny";
  const turn = SOUTHERN.has(place) ? 2 : 0;
  const season = (["winter", "spring", "summer", "autumn"] as const)[(Math.floor((month % 12) / 3) + turn) % 4];
  return season === "winter" && SNOWLESS.has(place) ? "mild" : season;
}
