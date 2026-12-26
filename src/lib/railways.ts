import { normalizeDestinationToken, resolveCityMeta } from "@/lib/city-catalog";
import { haversineKm } from "@/lib/travel";
import { getEffectiveField, type TransitRide, type Trip } from "@/types/trip";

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
const SEOUL: Area = [37.52, 126.98, 28];
const BUSAN: Area = [35.15, 129.04, 18];
const DAEGU: Area = [35.87, 128.6, 15];
const TAIPEI: Area = [25.05, 121.52, 16];
const KAOHSIUNG: Area = [22.66, 120.31, 18];
const HANOI: Area = [21.02, 105.84, 15];
const SAIGON: Area = [10.82, 106.73, 18];
const BANGKOK: Area = [13.77, 100.55, 25];
const KUALA_LUMPUR: Area = [3.1, 101.63, 35];
const MANILA: Area = [14.58, 121.01, 16];

/**
 * Railways and roughly where each one runs. Japan's start with JR, then the ones used most.
 * Elsewhere a city's own metro comes before the trains that leave it.
 */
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

  // South Korea. SRT joined Korail in September 2026, and its trains now run as KTX
  ["Seoul Subway", SEOUL],
  ["Busan Metro", BUSAN],
  ["Daegu Metro", DAEGU],
  ["Incheon Subway", [37.46, 126.68, 14]],
  ["AREX", [37.52, 126.72, 27]],
  ["KTX", SEOUL, BUSAN, DAEGU, [37.76, 128.88, 12], [35.85, 127.16, 12], [34.8, 127.6, 20], [35.8, 129.14, 12],
    [36.33, 127.43, 15], [35.14, 126.79, 12], [36.57, 128.7, 12], [36.07, 129.34, 10], [35.55, 129.14, 12], [34.79, 126.39, 10]],
  // Stops short of Jeju, which has no trains
  ["Korail", [36.4, 127.9, 190]],
  ["Shinbundang Line", [37.4, 127.08, 18]],
  ["Busan-Gimhae Light Rail", BUSAN],

  // Taiwan
  ["Taipei Metro", TAIPEI],
  ["Kaohsiung Metro", KAOHSIUNG],
  ["Taichung MRT", [24.15, 120.66, 12]],
  ["New Taipei Metro", TAIPEI],
  ["Taoyuan Metro", [25.05, 121.35, 20]],
  ["Taiwan High Speed Rail", TAIPEI, KAOHSIUNG, [25.01, 121.21, 15], [24.81, 121.04, 12], [24.15, 120.63, 15],
    [23.46, 120.32, 15], [22.96, 120.24, 15]],
  ["Taiwan Railway", [23.75, 121, 175]],
  ["Alishan Forest Railway", [23.5, 120.65, 25]],

  // Vietnam
  ["Hanoi Metro", HANOI],
  ["Ho Chi Minh City Metro", SAIGON],
  // Sapa's trains stop at Lao Cai
  ["Vietnam Railways", HANOI, SAIGON, [22.49, 103.97, 30], [20.25, 105.97, 12], [20.86, 106.69, 12], [18.69, 105.67, 12],
    [17.47, 106.6, 15], [16.46, 107.58, 12], [16.07, 108.21, 12], [13.8, 109.15, 20], [12.25, 109.18, 12], [10.95, 108.08, 15]],

  // Thailand
  ["BTS Skytrain", BANGKOK],
  ["Bangkok MRT", BANGKOK],
  ["Airport Rail Link", BANGKOK],
  ["SRT Red Line", BANGKOK],
  ["State Railway of Thailand", BANGKOK, [14.35, 100.58, 12], [18.78, 99.02, 15], [18.28, 99.47, 12], [16.81, 100.26, 12],
    [14.03, 99.52, 20], [12.57, 99.95, 15], [9.1, 99.23, 20], [7, 100.47, 20], [14.97, 102.08, 15], [17.6, 102.78, 35], [15.2, 104.85, 15]],

  // Singapore, Malaysia, Hong Kong, Macau and Manila
  ["Singapore MRT", [1.35, 103.82, 25]],
  ["Sentosa Express", [1.3, 103.82, 12]],
  ["Rapid KL", KUALA_LUMPUR],
  ["KLIA Ekspres", KUALA_LUMPUR, [2.75, 101.71, 10]],
  ["KTM", KUALA_LUMPUR, [2.55, 102.05, 30], [4.6, 101.07, 15], [5.4, 100.38, 15], [6.12, 100.37, 12], [6.12, 102.2, 12], [1.46, 103.76, 10]],
  ["MTR", [22.35, 114.15, 25]],
  ["Hong Kong Tramways", [22.29, 114.17, 10]],
  ["Peak Tram", [22.29, 114.17, 10]],
  ["Macau LRT", [22.17, 113.55, 8]],
  ["LRT-1", MANILA],
  ["LRT-2", MANILA],
  ["MRT-3", MANILA],
];

export const RAILWAY_NAMES = RAILWAYS.map(([name]) => name);

/** Places people stay in that aren't among the guide's cities. In Japan unless it says otherwise */
const TOWNS: Array<[names: RegExp, at: Spot, country?: string]> = [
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
  [/\b(daejeon)\b/, [36.35, 127.38], "South Korea"],
  [/\b(taichung)\b/, [24.15, 120.67], "Taiwan"],
  [/\b(tainan)\b/, [22.99, 120.21], "Taiwan"],
  [/\b(chiayi|alishan)\b/, [23.48, 120.45], "Taiwan"],
  [/\b(hualien)\b/, [23.99, 121.6], "Taiwan"],
  [/\b(ayutthaya)\b/, [14.35, 100.57], "Thailand"],
  [/\b(hua hin)\b/, [12.57, 99.96], "Thailand"],
  [/\b(penang|george town|butterworth)\b/, [5.41, 100.34], "Malaysia"],
  [/\b(ipoh)\b/, [4.6, 101.08], "Malaysia"],
  [/\b(johor bahru)\b/, [1.46, 103.76], "Malaysia"],
];

interface Known { name: string; at: Spot; country: string }

/** A day can name more than one, as in "Kyoto / Osaka" */
function placesOf(cities: Array<string | undefined>): Known[] {
  return cities.flatMap((city) => city?.split(/[\/&+→]/) ?? []).flatMap((part): Known[] => {
    const name = normalizeDestinationToken(part);
    const town = TOWNS.find(([names]) => names.test(name));
    if (town) return [{ name, at: town[1], country: town[2] ?? "Japan" }];
    const known = resolveCityMeta(part);
    return known ? [{ name: known.city, at: [known.lat, known.lng], country: known.country }] : [];
  });
}
const spotsOf = (places: Known[]) => places.map(({ at }) => at);

/** A day trip from the city */
const NEARBY = 50;

const running = (spots: Spot[], extra = 0) =>
  RAILWAYS.filter(([, ...areas]) =>
    areas.some(([lat, lng, km]) => spots.some((at) => haversineKm(lat, lng, ...at) <= km + extra))
  ).map(([name]) => name);

type Travels = Pick<Trip, "days" | "items">;

/** A town nobody listed is still where its stops are */
const stopsOn = (trip: Travels, dayId: string) => trip.items.flatMap((item): Spot[] => {
  const at = item.dayId === dayId ? getEffectiveField(item.location) : null;
  return at?.lat && at.lng ? [[at.lat, at.lng]] : [];
});

/**
 * The railways to offer on a day: the ones in its city, then a day trip away,
 * then in the trip's other cities in that country. Somewhere without any gets none.
 */
export function railwaysOn(trip: Travels, dayId: string): string[] {
  const day = trip.days.find((d) => d.id === dayId);
  const named = placesOf([day?.city, day?.transferToCity]);
  const here = named.length ? spotsOf(named) : stopsOn(trip, dayId);
  const close = [...running(here), ...running(here, NEARBY)];
  if (here.length && !close.length) return [];
  const rest = placesOf(trip.days.flatMap((d) => [d.city, d.transferToCity]))
    .filter(({ country }) => !named.length || named.some((place) => place.country === country));
  return [...new Set([...close, ...running(spotsOf(rest))])];
}

/** Cities where people get around by road, even where a train or a short metro line stops */
const BY_ROAD = new Set([
  "Hanoi", "Ho Chi Minh City", "Da Nang", "Hoi An", "Hue", "Sapa", "Ninh Binh", "Phu Quoc", "Da Lat", "Nha Trang",
  "Chiang Mai", "Phuket", "Bali", "El Nido", "Siargao", "Cebu", "Boracay", "Bohol", "Baguio", "Jeju", "Sokcho", "Awaji",
]);

/** What a new ride on this day starts as. Somewhere unknown goes by the trip's latest ride, then by whether trains run there. */
export function usualMode(trip: Travels, dayId: string): TransitRide["mode"] {
  const day = trip.days.find((d) => d.id === dayId);
  const named = placesOf([day?.city, day?.transferToCity]);
  if (named.length) return named.every(({ name }) => BY_ROAD.has(name)) ? "car" : "rail";
  const latest = trip.items.reduce<Trip["items"][number] | null>(
    (last, item) => (item.ride && (!last || (item.updatedAt ?? "") > (last.updatedAt ?? "")) ? item : last), null);
  if (latest?.ride) return latest.ride.mode;
  const stops = stopsOn(trip, dayId);
  return stops.length && !running(stops, NEARBY).length ? "car" : "rail";
}
