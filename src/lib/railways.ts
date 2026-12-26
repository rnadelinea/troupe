import { normalizeDestinationToken, resolveCityMeta } from "@/lib/city-catalog";
import { haversineKm } from "@/lib/travel";
import { getEffectiveField, type Trip } from "@/types/trip";

type Spot = [lat: number, lng: number];
/** A circle around where a railway runs, in km */
type Area = [lat: number, lng: number, km: number];

const TOKYO: Area = [35.68, 139.72, 15];
const YOKOHAMA: Area = [35.45, 139.62, 12];
const KYOTO: Area = [35.01, 135.76, 10];
const OSAKA: Area = [34.69, 135.5, 12];
const KOBE: Area = [34.69, 135.19, 10];
const NAGOYA: Area = [35.17, 136.9, 15];
const FUKUOKA: Area = [33.59, 130.4, 12];

/** Japan's railways and roughly where each one runs. JR comes first, then the ones used most. */
const RAILWAYS: Array<[name: string, ...areas: Area[]]> = [
  ["JR East", [35.8, 139.7, 125], [36.9, 138.4, 80], [39, 140.7, 220]],
  ["JR West", [34.75, 135.4, 105], [34.5, 133, 130], [36.56, 136.65, 70], FUKUOKA],
  // Its Shinkansen also serves these cities
  ["JR Central", [35.6, 137, 70], [34.97, 138.38, 70], TOKYO, YOKOHAMA, KYOTO, OSAKA],
  ["JR Kyushu", [32.8, 130.9, 170]],
  ["JR Hokkaido", [43.2, 142.5, 260]],
  ["JR Shikoku", [33.75, 133.6, 105]],

  // Tokyo and around it
  ["Tokyo Metro", TOKYO],
  ["Toei Subway", TOKYO],
  ["Keikyu", TOKYO, YOKOHAMA, [35.28, 139.67, 12]],
  ["Keisei", TOKYO, [35.77, 140.35, 20]],
  ["Tokyo Monorail", TOKYO],
  ["Yurikamome", TOKYO],
  ["Rinkai Line", TOKYO],
  ["Tokyu", TOKYO, YOKOHAMA],
  ["Odakyu", TOKYO, [35.3, 139.3, 25]],
  ["Keio", TOKYO, [35.64, 139.35, 15]],
  ["Seibu", TOKYO, [35.9, 139.3, 25]],
  ["Tobu", TOKYO, [36.72, 139.65, 20], [35.92, 139.49, 12]],
  ["Tsukuba Express", TOKYO, [36.08, 140.11, 15]],
  ["Yokohama Subway", YOKOHAMA],
  ["Minatomirai Line", YOKOHAMA],
  ["Sotetsu", YOKOHAMA],
  ["Enoden", [35.32, 139.52, 10]],
  ["Shonan Monorail", [35.32, 139.52, 10]],
  ["Hakone Tozan Railway", [35.24, 139.08, 25]],
  ["Fujikyu Railway", [35.49, 138.8, 30]],
  ["Izukyu", [34.85, 139.05, 25]],
  ["Izuhakone Railway", [35.1, 138.98, 20]],

  // Kyoto, Osaka, Kobe and around them
  ["Osaka Metro", OSAKA],
  ["Kyoto Subway", KYOTO],
  ["Hankyu", OSAKA, KYOTO, KOBE],
  ["Keihan", OSAKA, KYOTO, [35.01, 135.86, 8]],
  ["Kintetsu", OSAKA, KYOTO, NAGOYA, [34.68, 135.8, 20], [34.6, 136.6, 30]],
  ["Nankai", OSAKA, [34.35, 135.35, 25]],
  ["Hanshin", OSAKA, KOBE],
  ["Kobe Subway", KOBE],
  ["Randen", KYOTO],
  ["Eizan", KYOTO],
  ["Sagano Scenic Railway", KYOTO],
  ["Osaka Monorail", OSAKA],
  ["Hankai Tramway", OSAKA],
  ["Port Liner", KOBE],
  ["Kobe Electric Railway", KOBE],
  ["Sanyo Electric Railway", KOBE, [34.8, 134.75, 15]],
  ["Ohmi Railway", [35.15, 136.2, 25]],
  ["Kyoto Tango Railway", [35.57, 135.1, 35]],
  ["Wakayama Electric Railway", [34.22, 135.22, 12]],

  // Nagoya and the middle of the country
  ["Nagoya Subway", NAGOYA],
  ["Meitetsu", [35.15, 136.95, 40]],
  ["Aonami Line", NAGOYA],
  ["Linimo", NAGOYA],
  ["Shizuoka Railway", [34.98, 138.4, 12]],
  ["Oigawa Railway", [35, 138.1, 25]],
  ["Nagano Electric Railway", [36.7, 138.27, 20]],
  ["Shinano Railway", [36.45, 138.35, 30]],
  ["Alpico Kotsu", [36.2, 137.9, 25]],
  ["Hokuriku Railroad", [36.56, 136.65, 15]],
  ["IR Ishikawa Railway", [36.56, 136.65, 20]],
  ["Toyama Chiho Railway", [36.68, 137.3, 25]],
  ["Ainokaze Toyama Railway", [36.72, 137.2, 30]],
  ["Echizen Railway", [36.12, 136.3, 20]],
  ["Fukui Railway", [36, 136.2, 15]],

  // The north
  ["Sapporo Subway", [43.06, 141.35, 12]],
  ["Sapporo Streetcar", [43.06, 141.35, 12]],
  ["Hakodate Tram", [41.78, 140.74, 10]],
  ["South Hokkaido Railway", [41.8, 140.65, 20]],
  ["Sendai Subway", [38.26, 140.87, 12]],
  ["Aizu Railway", [37.4, 139.85, 25]],
  ["Sanriku Railway", [39.5, 141.9, 45]],
  ["Tsugaru Railway", [40.85, 140.45, 20]],

  // The west and the islands
  ["Okayama Tram", [34.66, 133.93, 10]],
  ["Hiroden", [34.38, 132.42, 18]],
  ["Astram Line", [34.42, 132.44, 10]],
  ["Ichibata Electric Railway", [35.43, 132.88, 22]],
  ["Kotoden", [34.29, 134.05, 18]],
  ["Iyotetsu", [33.84, 132.77, 12]],
  ["Tosaden", [33.56, 133.54, 12]],
  ["Fukuoka Subway", FUKUOKA],
  ["Nishitetsu", FUKUOKA, [33.35, 130.5, 20]],
  ["Kitakyushu Monorail", [33.87, 130.88, 12]],
  ["Nagasaki Tram", [32.75, 129.88, 10]],
  ["Shimabara Railway", [32.8, 130.25, 20]],
  ["Kumamoto Tram", [32.8, 130.71, 10]],
  ["Kagoshima Tram", [31.58, 130.55, 10]],
  ["Yui Rail", [26.21, 127.7, 15]],
];

export const RAILWAY_NAMES = RAILWAYS.map(([name]) => name);

/** Places people stay in that aren't among the guide's cities */
const TOWNS: Array<[names: RegExp, at: Spot]> = [
  [/\b(yokohama)\b/, [35.45, 139.63]],
  [/\b(kamakura|enoshima|fujisawa)\b/, [35.32, 139.54]],
  [/\b(hakone|odawara)\b/, [35.24, 139.08]],
  [/\b(nikko)\b/, [36.72, 139.69]],
  [/\b(kawaguchiko|fujikawaguchiko|fujiyoshida|mount fuji|mt fuji)\b/, [35.5, 138.77]],
  [/\b(narita)\b/, [35.78, 140.32]],
  [/\b(kawagoe)\b/, [35.92, 139.49]],
  [/\b(atami|ito|shimoda|izu)\b/, [34.95, 139.07]],
  [/\b(shizuoka)\b/, [34.98, 138.38]],
  [/\b(karuizawa)\b/, [36.34, 138.63]],
  [/\b(nagano|yudanaka|shibu onsen|nozawa onsen)\b/, [36.65, 138.2]],
  [/\b(hakuba)\b/, [36.7, 137.86]],
  [/\b(matsumoto|kamikochi)\b/, [36.24, 137.97]],
  [/\b(niigata|yuzawa|echigo yuzawa)\b/, [37.4, 138.95]],
  [/\b(kanazawa)\b/, [36.56, 136.65]],
  [/\b(toyama)\b/, [36.7, 137.21]],
  [/\b(fukui)\b/, [36.06, 136.22]],
  [/\b(ise|toba)\b/, [34.49, 136.72]],
  [/\b(amanohashidate|ine)\b/, [35.57, 135.19]],
  [/\b(okayama|kurashiki|naoshima)\b/, [34.62, 133.87]],
  [/\b(hiroshima|miyajima|hatsukaichi)\b/, [34.39, 132.45]],
  [/\b(matsue|izumo)\b/, [35.42, 132.9]],
  [/\b(tottori)\b/, [35.5, 134.23]],
  [/\b(takamatsu)\b/, [34.34, 134.05]],
  [/\b(matsuyama|dogo onsen)\b/, [33.84, 132.77]],
  [/\b(kochi)\b/, [33.56, 133.53]],
  [/\b(tokushima|naruto)\b/, [34.07, 134.55]],
  [/\b(kitakyushu|kokura|mojiko)\b/, [33.88, 130.88]],
  [/\b(beppu|yufuin|oita)\b/, [33.27, 131.45]],
  [/\b(nagasaki)\b/, [32.75, 129.88]],
  [/\b(kumamoto|aso)\b/, [32.8, 130.71]],
  [/\b(kagoshima|ibusuki)\b/, [31.58, 130.55]],
  [/\b(okinawa|naha)\b/, [26.21, 127.69]],
  [/\b(sendai|matsushima)\b/, [38.27, 140.87]],
  [/\b(aomori|hirosaki)\b/, [40.7, 140.6]],
  [/\b(aizuwakamatsu|aizu)\b/, [37.49, 139.93]],
  [/\b(hakodate)\b/, [41.77, 140.73]],
  [/\b(niseko|kutchan)\b/, [42.86, 140.69]],
  [/\b(asahikawa|furano|biei)\b/, [43.6, 142.45]],
];

/** A day can name more than one, as in "Kyoto / Osaka" */
function spotsOf(cities: Array<string | undefined>): Spot[] {
  return cities.flatMap((city) => city?.split(/[\/&+→]/) ?? []).flatMap((part): Spot[] => {
    const name = normalizeDestinationToken(part);
    const town = TOWNS.find(([names]) => names.test(name));
    if (town) return [town[1]];
    const known = resolveCityMeta(part);
    return known ? [[known.lat, known.lng]] : [];
  });
}

/** A day trip from the city */
const NEARBY = 50;

const running = (spots: Spot[], extra = 0) =>
  RAILWAYS.filter(([, ...areas]) =>
    areas.some(([lat, lng, km]) => spots.some((at) => haversineKm(lat, lng, ...at) <= km + extra))
  ).map(([name]) => name);

/**
 * The railways to offer on a day: the ones in its city, then a day trip away,
 * then in the trip's other cities. Somewhere without any gets none.
 */
export function railwaysOn(trip: Pick<Trip, "days" | "items">, dayId: string): string[] {
  const day = trip.days.find((d) => d.id === dayId);
  let here = spotsOf([day?.city, day?.transferToCity]);
  // A town nobody listed is still where its stops are
  if (!here.length) {
    here = trip.items.flatMap((item): Spot[] => {
      const at = item.dayId === dayId ? getEffectiveField(item.location) : null;
      return at?.lat && at.lng ? [[at.lat, at.lng]] : [];
    });
  }
  const close = [...running(here), ...running(here, NEARBY)];
  if (here.length && !close.length) return [];
  return [...new Set([...close, ...running(spotsOf(trip.days.flatMap((d) => [d.city, d.transferToCity])))])];
}
