import snapshot from "../../data/klook.json";
import {
  detectCountryForCities,
  doesPlaceMatchCityToken,
  normalizeDestinationToken,
  resolveCityMeta,
} from "@/lib/city-catalog";
import type { CurrencyCode, PlaceCategory } from "@/types/trip";

export interface KlookCatalogItem {
  id: string;
  title: string;
  city: string;
  country: string;
  address: string;
  lat?: number;
  lng?: number;
  price?: number;
  packagePrice?: number;
  currency: CurrencyCode;
  durationMinutes: number;
  category: PlaceCategory;
  klookUrl: string;
  note?: string;
  rating?: string;
  reviews?: string;
  checked?: string;
  group?: boolean;
}

const kansai = new Set([
  "Kansai", "Osaka", "Kyoto", "Kobe", "Nara", "Otsu", "Wakayama", "Himeji",
  "Shiga", "Hyogo", "Mie", "Uji", "Koyasan", "Kinosaki", "Ine", "Awaji",
  "Ise", "Hikone", "Shirahama", "Kumano",
]);
const destinations = new Set([...kansai, "Da Nang"].map(normalizeDestinationToken));

// Load the larger discovery index only when the traveler opens Klook.
let expandedCatalog: Promise<KlookCatalogItem[]> | undefined;
function loadActivities() {
  return expandedCatalog ??= import("../../data/klook-listings.json").then(({ default: data }) => {
    const listings = data.listings.map((row): KlookCatalogItem => {
      // The address often says it plainly where the title is only a train's name. "Open Tour" is a bus company
      const said = `${row.title} ${row.slug.replace(/-/g, " ")}`.replace(/\bopen tour\b/gi, "");
      const transit = /\b(transfers?|rail pass|airport bus|train tickets?|limited express|shuttle)\b/i.test(said) &&
        !/\b(tours?|day trip|rafting)\b/i.test(said);
      const food = /\b(restaurant|dining|buffet|omakase)\b/i.test(row.title);
      return {
        id: row.slug.split("-")[0],
        title: row.title,
        city: row.city,
        country: row.city === "Da Nang" ? "Vietnam" : "Japan",
        address: "",
        category: transit ? "transit" : food ? "food" : "activity",
        durationMinutes: row.minutes ?? (transit ? 60 : 120),
        klookUrl: `https://www.klook.com/activity/${row.slug}/`,
        currency: "USD",
        packagePrice: row.usd ?? undefined,
        rating: row.rating ?? undefined,
        reviews: row.reviews ?? undefined,
        checked: data.collected,
        note: `${row.city} · Confirm meeting point, duration and package price on Klook.`,
      };
    });
    const known = new Set(KLOOK_CATALOG.map(item => item.id));
    return KLOOK_CATALOG.concat(listings.filter(item => !known.has(item.id)));
  }).catch(() => {
    expandedCatalog = undefined;
    return KLOOK_CATALOG;
  });
}

export const KLOOK_CATALOG: KlookCatalogItem[] = [
  ...(snapshot as KlookCatalogItem[]),
  // =========================================================================
  // VIETNAM
  // =========================================================================
  {
    id: "13913",
    title: "Ha Long Bay 1-Day Luxury Cruise from Hanoi",
    city: "Hanoi",
    country: "Vietnam",
    address: "Tuan Chau Marina / Hanoi Old Quarter Pickup",
    lat: 20.9101,
    lng: 107.1839,
    price: 1150000,
    currency: "VND",
    durationMinutes: 480,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/13913-halong-bay-day-tour-hanoi/",
    note: "Includes roundtrip expressway shuttle, Sung Sot Cave, kayaking & seafood lunch",
  },
  {
    id: "13924",
    title: "Ninh Binh Full-Day Tour: Hoa Lu, Trang An & Mua Cave",
    city: "Hanoi",
    country: "Vietnam",
    address: "Hanoi Old Quarter Pickup → Ninh Binh, Vietnam",
    lat: 20.2506,
    lng: 105.9154,
    price: 980000,
    currency: "VND",
    durationMinutes: 540,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/13924-ninh-binh-full-day-tour-hanoi/",
    note: "Limousine van pickup, Trang An boat ride, Hang Mua peak climb & buffet lunch",
  },
  {
    id: "19471",
    title: "Thang Long Water Puppet Theatre Skip-the-Line Ticket",
    city: "Hanoi",
    country: "Vietnam",
    address: "57B Dinh Tien Hoang, Hoan Kiem, Hanoi",
    lat: 21.0316,
    lng: 105.8535,
    price: 200000,
    currency: "VND",
    durationMinutes: 60,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/19471-thang-long-water-puppet-show-hanoi/",
    note: "50-minute traditional puppet show with live Vietnamese folk music",
  },
  {
    id: "16380",
    title: "Lotte Center Hanoi Observation Deck Ticket",
    city: "Hanoi",
    country: "Vietnam",
    address: "54 Lieu Giai, Ba Dinh, Hanoi",
    lat: 21.0319,
    lng: 105.8126,
    price: 230000,
    currency: "VND",
    durationMinutes: 90,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/16380-lotte-center-observation-deck-hanoi/",
    note: "65F panoramic deck with glass Sky Walk overlooking Hanoi & West Lake",
  },
  {
    id: "1445",
    title: "Noi Bai International Airport (HAN) Private Transfer",
    city: "Hanoi",
    country: "Vietnam",
    address: "Noi Bai International Airport → Hanoi Old Quarter",
    lat: 21.2187,
    lng: 105.8042,
    price: 360000,
    currency: "VND",
    durationMinutes: 45,
    category: "transit",
    klookUrl: "https://www.klook.com/activity/1445-noi-bai-airport-transfers-hanoi/",
    note: "Direct hotel drop-off with flight tracking; sedan & 7-seater van options",
  },
  {
    id: "105621",
    title: "Vietnam 4G/5G Unlimited eSIM (Viettel / Vinaphone)",
    city: "Hanoi",
    country: "Vietnam",
    address: "Instant QR eSIM Delivery (Nationwide Vietnam)",
    lat: 21.0285,
    lng: 105.8542,
    price: 9.5,
    currency: "USD",
    durationMinutes: 15,
    category: "other",
    klookUrl:
      "https://www.klook.com/activity/105621-vietnam-esim-high-speed-internet-qr-code-voucher/",
    note: "Works nationwide across Hanoi, Da Nang, Hoi An & HCMC — activate via QR",
  },
  {
    id: "20560",
    title: "Hoi An Memories Show & Impression Theme Park Ticket",
    city: "Hoi An",
    country: "Vietnam",
    address: "200 Nguyen Tri Phuong, Cam Nam, Hoi An",
    lat: 15.8748,
    lng: 108.3389,
    price: 600000,
    currency: "VND",
    durationMinutes: 150,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/20560-hoi-an-memories-show-ticket-da-nang/",
    note: "Outdoor spectacle with 500 performers; includes Impression Theme Park entry",
  },
  {
    id: "16932",
    title: "Cam Thanh Coconut Basket Boat & Cooking Class",
    city: "Hoi An",
    country: "Vietnam",
    address: "Cam Thanh Coconut Forest, Hoi An",
    lat: 15.8758,
    lng: 108.3688,
    price: 420000,
    currency: "VND",
    durationMinutes: 180,
    category: "activity",
    klookUrl:
      "https://www.klook.com/activity/16932-cam-thanh-coconut-village-basket-boat-hoi-an/",
    note: "Bamboo basket boat ride through nipa palm waterways + local market & cooking",
  },
  {
    id: "13935",
    title: "Hue Imperial City & Royal Tombs Full-Day Tour",
    city: "Hue",
    country: "Vietnam",
    address: "Hai Van Pass → Hue Citadel & Khai Dinh Tomb",
    lat: 16.4698,
    lng: 107.5784,
    price: 1050000,
    currency: "VND",
    durationMinutes: 540,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/13935-hue-city-day-tour-da-nang/",
    note: "Scenic Hai Van Pass drive, UNESCO Imperial Citadel, Thien Mu Pagoda & lunch",
  },
  {
    id: "1398",
    title: "Cu Chi Tunnels Half-Day Guided Tour",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    address: "Phu Hiep, Cu Chi, Ho Chi Minh City",
    lat: 11.1424,
    lng: 106.4622,
    price: 450000,
    currency: "VND",
    durationMinutes: 300,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/1398-cu-chi-tunnels-ho-chi-minh-city/",
    note: "District 1 pickup, English-speaking guide & underground tunnel walk",
  },
  {
    id: "1396",
    title: "Mekong Delta Full-Day Tour (My Tho & Ben Tre)",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    address: "District 1 Pickup → Mekong Delta, Vietnam",
    lat: 10.3541,
    lng: 106.3646,
    price: 620000,
    currency: "VND",
    durationMinutes: 480,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/1396-mekong-delta-day-tour-ho-chi-minh-city/",
    note: "Sampan canal ride, coconut candy workshop, fruit tasting & lunch included",
  },
  {
    id: "14231",
    title: "Saigon River Dinner Cruise Ticket",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    address: "Saigon Port, 5 Nguyen Tat Thanh, District 4, HCMC",
    lat: 10.7681,
    lng: 106.7072,
    price: 520000,
    currency: "VND",
    durationMinutes: 120,
    category: "activity",
    klookUrl:
      "https://www.klook.com/activity/14231-saigon-river-dinner-cruise-ho-chi-minh-city/",
    note: "2-hour skyline dinner cruise with Vietnamese set menu & live music",
  },
  {
    id: "25150",
    title: "Landmark 81 SkyView Observation Deck Ticket",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    address: "720A Dien Bien Phu, Binh Thanh, Ho Chi Minh City",
    lat: 10.795,
    lng: 106.7218,
    price: 420000,
    currency: "VND",
    durationMinutes: 90,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/25150-landmark-81-skyview-ho-chi-minh-city/",
    note: "Direct QR entry to 79F–81F observation floors of Vietnam's tallest tower",
  },
  {
    id: "72643",
    title: "Tan Son Nhat Airport (SGN) Fast-Track Immigration VIP",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    address: "Tan Son Nhat International Airport, HCMC",
    lat: 10.8185,
    lng: 106.6588,
    price: 750000,
    currency: "VND",
    durationMinutes: 30,
    category: "transit",
    klookUrl:
      "https://www.klook.com/activity/72643-tan-son-nhat-airport-fast-track-ho-chi-minh-city/",
    note: "Skip long arrival/departure immigration queues at SGN airport",
  },
  {
    id: "19961",
    title: "Sun World Fansipan Legend Cable Car Ticket",
    city: "Sapa",
    country: "Vietnam",
    address: "Nguyen Chi Thanh, Sa Pa, Lao Cai",
    lat: 22.3274,
    lng: 103.8294,
    price: 850000,
    currency: "VND",
    durationMinutes: 240,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/19961-fansipan-cable-car-ticket-sapa/",
    note: "Roundtrip cable car to the 3,143m summit of Indochina; optional funicular",
  },
  {
    id: "19697",
    title: "Sun World Hon Thom Nature Park Cable Car Ticket",
    city: "Phu Quoc",
    country: "Vietnam",
    address: "An Thoi Station, Sunset Town, Phu Quoc",
    lat: 10.0252,
    lng: 104.0063,
    price: 650000,
    currency: "VND",
    durationMinutes: 300,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/19697-hon-thom-cable-car-phu-quoc/",
    note: "Includes sea-crossing cable car & Aquatopia Water Park entry",
  },
  {
    id: "43354",
    title: "VinWonders & Vinpearl Safari Phu Quoc Combo Ticket",
    city: "Phu Quoc",
    country: "Vietnam",
    address: "Bai Dai, Ganh Dau, Phu Quoc",
    lat: 10.3358,
    lng: 103.8543,
    price: 1350000,
    currency: "VND",
    durationMinutes: 360,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/43354-vinwonders-phu-quoc-ticket/",
    note: "Full-day access to Vietnam's largest theme park & open wildlife safari",
  },
  {
    id: "40246",
    title: "Datanla New Alpine Coaster Ticket",
    city: "Da Lat",
    country: "Vietnam",
    address: "QL20 Deo Prenn, Ward 3, Da Lat",
    lat: 11.9029,
    lng: 108.4494,
    price: 250000,
    currency: "VND",
    durationMinutes: 120,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/40246-datanla-alpine-coaster-da-lat/",
    note: "Roundtrip 2,400m pine-forest alpine coaster to Datanla Waterfall",
  },

  // =========================================================================
  // JAPAN
  // =========================================================================
  {
    id: "25300",
    title: "teamLab Planets TOKYO Ticket",
    city: "Tokyo",
    country: "Japan",
    address: "6-1-16 Toyosu, Koto-ku, Tokyo",
    lat: 35.6491,
    lng: 139.7898,
    price: 4200,
    currency: "JPY",
    durationMinutes: 120,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/25300-teamlab-planets-tokyo-ticket/",
    note: "Timed entry e-ticket; direct QR code admission",
  },
  {
    id: "70672",
    title: "SHIBUYA SKY Observation Deck Ticket",
    city: "Tokyo",
    country: "Japan",
    address: "2-24-12 Shibuya, Shibuya-ku, Tokyo",
    lat: 35.6584,
    lng: 139.7022,
    price: 2700,
    currency: "JPY",
    durationMinutes: 90,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/70672-shibuya-sky-tokyo/",
    note: "Rooftop 360° deck; sunset slots sell out early",
  },
  {
    id: "100450",
    title: "Tokyo DisneySea / Disneyland 1-Day Passport",
    city: "Tokyo",
    country: "Japan",
    address: "1-1 Maihama, Urayasu, Chiba",
    lat: 35.6267,
    lng: 139.8851,
    price: 9400,
    currency: "JPY",
    durationMinutes: 480,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/695-tokyo-disney-resort-1-day-pass-tokyo/",
    note: "Dynamic pricing ¥7,900–¥10,900 depending on date",
  },
  {
    id: "89412",
    title: "Warner Bros. Studio Tour Tokyo – Making of Harry Potter",
    city: "Tokyo",
    country: "Japan",
    address: "1-1-7 Kasugacho, Nerima City, Tokyo",
    lat: 35.7444,
    lng: 139.646,
    price: 6500,
    currency: "JPY",
    durationMinutes: 240,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/89412-warner-bros-studio-tour-tokyo/",
    note: "Allow 3.5–4 hours inside studio",
  },
  {
    id: "14122",
    title: "Kyoto Kimono Rental & Hair Styling (Higashiyama)",
    city: "Kyoto",
    country: "Japan",
    address: "Higashiyama Ward, Kyoto",
    lat: 34.9978,
    lng: 135.7805,
    price: 3800,
    currency: "JPY",
    durationMinutes: 180,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/14122-kimono-rental-kyoto/",
    note: "Return by 5:30 PM; walking distance to Kiyomizu-dera",
  },
  {
    id: "1012-shinkansen",
    title: "Tokaido Shinkansen Ticket (Tokyo → Kyoto)",
    city: "Tokyo",
    country: "Japan",
    address: "Tokyo Station → Kyoto Station",
    lat: 35.6812,
    lng: 139.7671,
    price: 14170,
    currency: "JPY",
    durationMinutes: 135,
    category: "transit",
    klookUrl: "https://www.klook.com/rails-4/1012-japan/route/tokyo-to-kyoto/",
    note: "Reserved seat on Nozomi bullet train",
  },
  {
    id: "109393",
    title: "Japan 5G Unlimited eSIM (5 Days)",
    city: "Tokyo",
    country: "Japan",
    address: "Instant QR eSIM Delivery",
    lat: 35.6762,
    lng: 139.6503,
    price: 14.5,
    currency: "USD",
    durationMinutes: 30,
    category: "other",
    klookUrl:
      "https://www.klook.com/activity/109393-japan-esim-high-speed-internet-qr-code-voucher/",
    note: "Activate before departure via QR code",
  },

  // =========================================================================
  // SOUTH KOREA, SINGAPORE, HONG KONG, TAIWAN, PHILIPPINES, THAILAND
  // =========================================================================
  {
    id: "1842",
    title: "N Seoul Tower Observatory Ticket",
    city: "Seoul",
    country: "South Korea",
    address: "105 Namsangongwon-gil, Yongsan-gu, Seoul",
    lat: 37.5512,
    lng: 126.9882,
    price: 19500,
    currency: "KRW",
    durationMinutes: 90,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/1842-n-seoul-tower-seoul/",
    note: "Cable car roundtrip sold separately",
  },
  {
    id: "249",
    title: "Everland Theme Park 1-Day Ticket",
    city: "Seoul",
    country: "South Korea",
    address: "199 Everland-ro, Pogok-eup, Yongin-si",
    lat: 37.2939,
    lng: 127.2025,
    price: 46000,
    currency: "KRW",
    durationMinutes: 360,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/249-everland-seoul/",
    note: "Includes direct QR code admission",
  },
  {
    id: "117",
    title: "Universal Studios Singapore 1-Day Ticket",
    city: "Singapore",
    country: "Singapore",
    address: "8 Sentosa Gateway, Singapore",
    lat: 1.254,
    lng: 103.8238,
    price: 83,
    currency: "SGD",
    durationMinutes: 360,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/117-universal-studios-singapore/",
    note: "Direct QR entry at Resorts World Sentosa",
  },
  {
    id: "127",
    title: "Gardens by the Bay (Flower Dome + Cloud Forest)",
    city: "Singapore",
    country: "Singapore",
    address: "18 Marina Gardens Dr, Singapore",
    lat: 1.2816,
    lng: 103.8636,
    price: 32,
    currency: "SGD",
    durationMinutes: 150,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/127-gardens-by-the-bay-singapore/",
    note: "Combo pass for both cooled conservatories",
  },
  {
    id: "39",
    title: "Hong Kong Disneyland 1-Day Ticket",
    city: "Hong Kong",
    country: "Hong Kong",
    address: "Lantau Island, Hong Kong",
    lat: 22.313,
    lng: 114.0413,
    price: 639,
    currency: "HKD",
    durationMinutes: 420,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/39-hong-kong-disneyland-resort-hong-kong/",
    note: "Tier 1 standard adult admission",
  },
  {
    id: "1659",
    title: "Taipei 101 Observatory Ticket",
    city: "Taipei",
    country: "Taiwan",
    address: "No. 7, Section 5, Xinyi Rd, Taipei",
    lat: 25.0339,
    lng: 121.5645,
    price: 600,
    currency: "TWD",
    durationMinutes: 90,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/1659-taipei-101-observatory-taipei/",
    note: "89F indoor + 91F outdoor deck",
  },
  {
    id: "1779",
    title: "El Nido Island Hopping Tour A (Big Lagoon)",
    city: "El Nido",
    country: "Philippines",
    address: "El Nido Town Pier, Palawan",
    lat: 11.1803,
    lng: 119.3895,
    price: 1350,
    currency: "PHP",
    durationMinutes: 420,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/1779-island-hopping-tour-a-palawan/",
    note: "Includes boat transfer, buffet lunch & guide",
  },
  {
    id: "19432",
    title: "Chao Phraya Princess Dinner Cruise",
    city: "Bangkok",
    country: "Thailand",
    address: "ICONSIAM Pier 2, Bangkok",
    lat: 13.7267,
    lng: 100.5105,
    price: 980,
    currency: "THB",
    durationMinutes: 120,
    category: "activity",
    klookUrl: "https://www.klook.com/activity/19432-chao-phraya-princess-cruise-bangkok/",
    note: "2-hour international buffet + live band",
  },
];

function extractKlookId(url: string): string | null {
  const match = url.match(/activity\/(\d+)/i);
  return match ? match[1] : null;
}

function titleFromKlookUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split("/").filter(Boolean);
    const last = segments[segments.length - 1] ?? "Klook Activity";
    const cleaned = last
      .replace(/^\d+-/, "")
      .replace(/[-_]+/g, " ")
      .trim();
    return cleaned
      .split(" ")
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  } catch {
    return "Klook Activity";
  }
}

function scoreItemForContext(
  item: KlookCatalogItem,
  cityHint: string,
  tripCities: string[],
  tripCountry: string | null
): number {
  if (cityHint) {
    if (kansai.has(item.city) && normalizeDestinationToken(cityHint) === "kansai") return 3;
    const activeMatch = doesPlaceMatchCityToken(item.city, item.country, cityHint);
    if (activeMatch === "city") return 3;
  }

  for (const tc of tripCities) {
    if (kansai.has(item.city) && normalizeDestinationToken(tc) === "kansai") return 2;
    const m = doesPlaceMatchCityToken(item.city, item.country, tc);
    if (m === "city") return 2;
  }

  if (
    tripCountry &&
    normalizeDestinationToken(item.country) === normalizeDestinationToken(tripCountry)
  ) {
    return 1;
  }

  if (cityHint) {
    const activeMatch = doesPlaceMatchCityToken(item.city, item.country, cityHint);
    if (activeMatch === "country") return 1;
  }

  return 0;
}

export interface KlookLookupResponse {
  mode: "url" | "search";
  fetchStatus?: "catalog-match" | "slug-parse";
  fetchedAt: string;
  message?: string;
  result?: KlookCatalogItem;
  results?: KlookCatalogItem[];
  klookSearchUrl?: string;
}

export async function lookupKlookClient(params: {
  url?: string;
  query?: string;
  cityHint?: string;
  tripCities?: string[];
}): Promise<KlookLookupResponse> {
  const cityHint = (params.cityHint ?? "").trim();
  const tripCities = Array.from(
    new Set(
      [cityHint, ...(params.tripCities ?? [])]
        .map((c) => c.trim())
        .filter((c) => Boolean(c) && c.toLowerCase() !== "destination")
    )
  );
  const fallbackMeta = resolveCityMeta(cityHint || tripCities[0]);
  const catalog = await loadActivities();

  // Mode 1: Pasted Klook URL lookup
  if (params.url && params.url.trim().length > 0) {
    const rawUrl = params.url.trim();
    const activityId = extractKlookId(rawUrl);
    const catalogMatch = catalog.find(
      (item) =>
        (activityId && item.id === activityId) ||
        item.klookUrl.toLowerCase() === rawUrl.toLowerCase()
    );

    if (catalogMatch) {
      return {
        mode: "url",
        fetchStatus: "catalog-match",
        fetchedAt: new Date().toISOString(),
        result: {
          ...catalogMatch,
          klookUrl: rawUrl,
        },
      };
    }

    const inferredTitle = titleFromKlookUrl(rawUrl);
    return {
      mode: "url",
      fetchStatus: "slug-parse",
      fetchedAt: new Date().toISOString(),
      message:
        "Extracted title & link from Klook URL. Verify or edit the latest package price from Klook.",
      result: {
        id: activityId ?? `klook-${Date.now()}`,
        title: inferredTitle,
        city: fallbackMeta?.city ?? (cityHint || "Destination"),
        country: fallbackMeta?.country ?? "",
        address: `Klook Activity (${cityHint || fallbackMeta?.city || "Verify location"})`,
        lat: fallbackMeta?.lat ?? 14.5995,
        lng: fallbackMeta?.lng ?? 120.9842,
        currency: fallbackMeta?.currency ?? "PHP",
        durationMinutes: 120,
        category: "activity",
        klookUrl: rawUrl,
        note: "Check live package options on Klook — editable anytime",
      },
    };
  }

  // Mode 2: Destination-scoped Klook activity search
  const rawQ = (params.query ?? "").trim();
  const normQ = normalizeDestinationToken(rawQ).replace(/\bdanang\b/g, "da nang");
  const hasDestinationContext = tripCities.length > 0;
  const tripCountry = detectCountryForCities(tripCities);
  const queryExplicitDestination = normQ && (resolveCityMeta(normQ) ||
    [...destinations].some(name => ` ${normQ} `.includes(` ${name} `)));

  const scored = catalog.map((item) => ({
    item,
    contextScore: scoreItemForContext(item, cityHint, tripCities, tripCountry),
  }));

  let filtered: KlookCatalogItem[];

  if (!normQ) {
    if (hasDestinationContext) {
      filtered = scored
        .filter((entry) => entry.contextScore > 0)
        .sort((a, b) => b.contextScore - a.contextScore)
        .map((entry) => entry.item);
    } else {
      filtered = catalog;
    }
  } else {
    const tokens = normQ.split(/\s+/).filter(Boolean);
    const textMatched = scored.filter(({ item }) => {
      if (normQ === "kansai") return kansai.has(item.city);
      if (destinations.has(normQ)) return normalizeDestinationToken(item.city) === normQ;
      const haystack = normalizeDestinationToken([
        item.title, kansai.has(item.city) ? "Kansai" : "", item.city, item.country,
        item.address, item.klookUrl.split("/activity/")[1], item.lat == null ? "" : item.note,
      ].join(" "));
      return tokens.every((token) => haystack.includes(token));
    });

    if (hasDestinationContext && !queryExplicitDestination && !tokens.includes("kansai")) {
      filtered = textMatched
        .filter((entry) => entry.contextScore > 0)
        .sort((a, b) => b.contextScore - a.contextScore)
        .map((entry) => entry.item);
    } else {
      filtered = textMatched
        .sort((a, b) => b.contextScore - a.contextScore)
        .map((entry) => entry.item);
    }
  }

  const searchTarget =
    rawQ && cityHint && !normQ.includes(normalizeDestinationToken(cityHint))
      ? `${rawQ} ${cityHint}`
      : rawQ || cityHint || tripCities[0] || "activities";

  const klookSearchUrl = `https://www.klook.com/en-PH/search/result/?query=${encodeURIComponent(
    searchTarget
  )}`;

  return {
    mode: "search",
    fetchedAt: new Date().toISOString(),
    results: filtered,
    klookSearchUrl,
  };
}
