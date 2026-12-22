import type { CurrencyCode, PlaceCategory } from "@/types/trip";

export interface CatalogPlace {
  id: string;
  name: string;
  address: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  category: PlaceCategory;
  listCategoryKey: "restaurants" | "activities" | "sights" | "shopping" | "cafes";
  defaultDurationMinutes: number;
  estimatedPrice?: {
    amount: number;
    currency: CurrencyCode;
  };
  klookUrl?: string;
  notes?: string;
}

export interface CityMeta {
  city: string;
  country: string;
  lat: number;
  lng: number;
  currency: CurrencyCode;
  aliases: string[];
}

export const CITY_META_LIST: CityMeta[] = [
  // Vietnam
  {
    city: "Hanoi",
    country: "Vietnam",
    lat: 21.0285,
    lng: 105.8542,
    currency: "VND",
    aliases: ["hanoi", "ha noi", "halong", "ha long", "halong bay", "ha long bay"],
  },
  {
    city: "Da Nang",
    country: "Vietnam",
    lat: 16.0544,
    lng: 108.2022,
    currency: "VND",
    aliases: ["da nang", "danang", "ba na hills", "bana hills"],
  },
  {
    city: "Hoi An",
    country: "Vietnam",
    lat: 15.8801,
    lng: 108.338,
    currency: "VND",
    aliases: ["hoi an", "hoian"],
  },
  {
    city: "Ho Chi Minh City",
    country: "Vietnam",
    lat: 10.7769,
    lng: 106.7009,
    currency: "VND",
    aliases: ["ho chi minh", "ho chi minh city", "hcmc", "saigon", "sai gon", "tphcm"],
  },
  {
    city: "Sapa",
    country: "Vietnam",
    lat: 22.3364,
    lng: 103.8438,
    currency: "VND",
    aliases: ["sapa", "sa pa", "fansipan"],
  },
  {
    city: "Ninh Binh",
    country: "Vietnam",
    lat: 20.2506,
    lng: 105.9745,
    currency: "VND",
    aliases: ["ninh binh", "ninhbinh", "trang an", "tam coc"],
  },
  {
    city: "Phu Quoc",
    country: "Vietnam",
    lat: 10.2899,
    lng: 103.984,
    currency: "VND",
    aliases: ["phu quoc", "phuquoc"],
  },
  {
    city: "Hue",
    country: "Vietnam",
    lat: 16.4637,
    lng: 107.5909,
    currency: "VND",
    aliases: ["hue", "hue city"],
  },
  {
    city: "Da Lat",
    country: "Vietnam",
    lat: 11.9404,
    lng: 108.4583,
    currency: "VND",
    aliases: ["da lat", "dalat"],
  },
  {
    city: "Nha Trang",
    country: "Vietnam",
    lat: 12.2388,
    lng: 109.1967,
    currency: "VND",
    aliases: ["nha trang", "nhatrang"],
  },
  // Japan
  {
    city: "Tokyo",
    country: "Japan",
    lat: 35.6762,
    lng: 139.6503,
    currency: "JPY",
    aliases: ["tokyo", "shibuya", "shinjuku", "asakusa", "ginza", "harajuku"],
  },
  {
    city: "Kyoto",
    country: "Japan",
    lat: 35.0116,
    lng: 135.7681,
    currency: "JPY",
    aliases: ["kyoto", "gion", "arashiyama"],
  },
  {
    city: "Osaka",
    country: "Japan",
    lat: 34.6937,
    lng: 135.5023,
    currency: "JPY",
    aliases: ["osaka", "dotonbori", "namba", "umeda"],
  },
  // South Korea
  {
    city: "Seoul",
    country: "South Korea",
    lat: 37.5665,
    lng: 126.978,
    currency: "KRW",
    aliases: ["seoul", "myeongdong", "hongdae", "gangnam"],
  },
  {
    city: "Busan",
    country: "South Korea",
    lat: 35.1796,
    lng: 129.0756,
    currency: "KRW",
    aliases: ["busan", "haeundae"],
  },
  // Taiwan
  {
    city: "Taipei",
    country: "Taiwan",
    lat: 25.033,
    lng: 121.5654,
    currency: "TWD",
    aliases: ["taipei", "jiufen", "ximending"],
  },
  // Thailand
  {
    city: "Bangkok",
    country: "Thailand",
    lat: 13.7563,
    lng: 100.5018,
    currency: "THB",
    aliases: ["bangkok", "bkk"],
  },
  // Singapore
  {
    city: "Singapore",
    country: "Singapore",
    lat: 1.3521,
    lng: 103.8198,
    currency: "SGD",
    aliases: ["singapore", "sentosa"],
  },
  // Hong Kong
  {
    city: "Hong Kong",
    country: "Hong Kong",
    lat: 22.3193,
    lng: 114.1694,
    currency: "HKD",
    aliases: ["hong kong", "hongkong", "hk", "kowloon"],
  },
  // Philippines
  {
    city: "El Nido",
    country: "Philippines",
    lat: 11.1803,
    lng: 119.3895,
    currency: "PHP",
    aliases: ["el nido", "elnido", "palawan"],
  },
  {
    city: "Siargao",
    country: "Philippines",
    lat: 9.8482,
    lng: 126.0458,
    currency: "PHP",
    aliases: ["siargao", "general luna"],
  },
];

const COUNTRY_DEFAULT_CITY: Record<string, string> = {
  vietnam: "Hanoi",
  "viet nam": "Hanoi",
  japan: "Tokyo",
  "south korea": "Seoul",
  korea: "Seoul",
  taiwan: "Taipei",
  thailand: "Bangkok",
  singapore: "Singapore",
  "hong kong": "Hong Kong",
  philippines: "El Nido",
};

export function normalizeDestinationToken(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasWholePhrase(haystack: string, phrase: string): boolean {
  if (!haystack || !phrase) return false;
  if (haystack === phrase) return true;
  return ` ${haystack} `.includes(` ${phrase} `);
}

export function resolveCityMeta(rawHint?: string | null): CityMeta | null {
  if (!rawHint) return null;
  const norm = normalizeDestinationToken(rawHint);
  if (!norm) return null;

  // Direct alias or city name match (whole-phrase boundary so "bus" never matches "busan")
  for (const meta of CITY_META_LIST) {
    const cityNorm = normalizeDestinationToken(meta.city);
    if (
      hasWholePhrase(norm, cityNorm) ||
      meta.aliases.some((a) => hasWholePhrase(norm, a))
    ) {
      return meta;
    }
  }

  // Country-level match (e.g. "Vietnam", "Japan")
  for (const [countryKey, defaultCity] of Object.entries(COUNTRY_DEFAULT_CITY)) {
    if (hasWholePhrase(norm, countryKey)) {
      return (
        CITY_META_LIST.find(
          (m) => normalizeDestinationToken(m.city) === normalizeDestinationToken(defaultCity)
        ) ?? null
      );
    }
  }

  return null;
}

export function detectCountryForCities(cities: string[]): string | null {
  for (const raw of cities) {
    const norm = normalizeDestinationToken(raw);
    if (!norm) continue;
    for (const [countryKey, defaultCity] of Object.entries(COUNTRY_DEFAULT_CITY)) {
      if (hasWholePhrase(norm, countryKey)) {
        const meta = CITY_META_LIST.find(
          (m) => normalizeDestinationToken(m.city) === normalizeDestinationToken(defaultCity)
        );
        if (meta) return meta.country;
      }
    }
    const meta = resolveCityMeta(raw);
    if (meta) return meta.country;
  }
  return null;
}

export function doesPlaceMatchCityToken(
  placeCity: string,
  placeCountry: string,
  rawToken: string
): "city" | "country" | null {
  const token = normalizeDestinationToken(rawToken);
  if (!token) return null;

  const pCity = normalizeDestinationToken(placeCity);
  const pCountry = normalizeDestinationToken(placeCountry);

  // Check alias-resolved canonical city (unless the token is strictly a country name like "Vietnam")
  const hasSpecificCityAlias = CITY_META_LIST.some((m) =>
    m.aliases.some((a) => hasWholePhrase(token, a))
  );
  const isCountryOnlyToken =
    !hasSpecificCityAlias &&
    Object.keys(COUNTRY_DEFAULT_CITY).some((k) => hasWholePhrase(token, k));

  const resolved = resolveCityMeta(rawToken);
  if (!isCountryOnlyToken && resolved && normalizeDestinationToken(resolved.city) === pCity) {
    return "city";
  }

  if (hasWholePhrase(token, pCity) || hasWholePhrase(pCity, token)) {
    return "city";
  }

  // Country match (e.g. "Vietnam" or "Viet Nam" matches all Vietnam cities)
  const normalizedCountryToken = token.replace(/\bviet nam\b/g, "vietnam");
  if (
    hasWholePhrase(normalizedCountryToken, pCountry) ||
    hasWholePhrase(pCountry, normalizedCountryToken)
  ) {
    return "country";
  }

  return null;
}

export const CITY_PLACES_CATALOG: CatalogPlace[] = [
  // =========================================================================
  // VIETNAM — HANOI
  // =========================================================================
  {
    id: "vn-hanoi-old-quarter",
    name: "Hanoi Old Quarter & Hoan Kiem Lake",
    address: "Hoan Kiem District, Hanoi, Vietnam",
    city: "Hanoi",
    country: "Vietnam",
    lat: 21.0285,
    lng: 105.8542,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 50000, currency: "VND" },
    notes: "Weekend walking street starts Friday 7 PM; cross red Huc Bridge to Ngoc Son Temple.",
  },
  {
    id: "vn-halong-bay",
    name: "Ha Long Bay 1-Day Luxury Cruise from Hanoi",
    address: "Tuan Chau Marina / Hanoi Old Quarter Pickup",
    city: "Hanoi",
    country: "Vietnam",
    lat: 20.9101,
    lng: 107.1839,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 480,
    estimatedPrice: { amount: 1150000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/13913-halong-bay-day-tour-hanoi/",
    notes: "Includes roundtrip expressway shuttle, Sung Sot Cave, kayaking & Titop Island.",
  },
  {
    id: "vn-ninh-binh-day-tour",
    name: "Ninh Binh Full-Day Tour (Trang An, Hoa Lu & Mua Cave)",
    address: "Hanoi Old Quarter Pickup → Ninh Binh, Vietnam",
    city: "Hanoi",
    country: "Vietnam",
    lat: 20.2506,
    lng: 105.9154,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 540,
    estimatedPrice: { amount: 980000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/13924-ninh-binh-full-day-tour-hanoi/",
    notes: "Climb 500 steps at Hang Mua for the iconic dragon-ridge rice valley view.",
  },
  {
    id: "vn-banh-mi-25",
    name: "Banh Mi 25",
    address: "25 Hang Ca, Hoan Kiem, Hanoi, Vietnam",
    city: "Hanoi",
    country: "Vietnam",
    lat: 21.0368,
    lng: 105.8498,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 45,
    estimatedPrice: { amount: 45000, currency: "VND" },
    notes: "Crispy baguette with grilled pork, pate & herbs; sit-down cafe across the street.",
  },
  {
    id: "vn-giang-egg-coffee",
    name: "Cafe Giang (Original Hanoi Egg Coffee)",
    address: "39 Nguyen Huu Huan, Hoan Kiem, Hanoi, Vietnam",
    city: "Hanoi",
    country: "Vietnam",
    lat: 21.0324,
    lng: 105.8549,
    category: "food",
    listCategoryKey: "cafes",
    defaultDurationMinutes: 45,
    estimatedPrice: { amount: 40000, currency: "VND" },
    notes: "Hidden alleyway entrance; order both hot & iced Ca Phe Trung (egg coffee).",
  },
  {
    id: "vn-bun-cha-huong-lien",
    name: "Bun Cha Huong Lien (Obama Bun Cha)",
    address: "24 Le Van Huu, Hai Ba Trung, Hanoi, Vietnam",
    city: "Hanoi",
    country: "Vietnam",
    lat: 21.0181,
    lng: 105.8537,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 60,
    estimatedPrice: { amount: 110000, currency: "VND" },
    notes: "Order the Combo Obama: smoky grilled pork bun cha + seafood nem spring roll.",
  },
  {
    id: "vn-pho-bat-dan",
    name: "Pho Gia Truyen Bat Dan",
    address: "49 Bat Dan, Hoan Kiem, Hanoi, Vietnam",
    city: "Hanoi",
    country: "Vietnam",
    lat: 21.0332,
    lng: 105.8466,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 45,
    estimatedPrice: { amount: 65000, currency: "VND" },
    notes: "Classic Northern-style beef pho with clear broth; go before 9 AM to beat the line.",
  },
  {
    id: "vn-train-street",
    name: "Hanoi Train Street Cafes",
    address: "3 Tran Phu, Hoan Kiem, Hanoi, Vietnam",
    city: "Hanoi",
    country: "Vietnam",
    lat: 21.0299,
    lng: 105.8438,
    category: "sight",
    listCategoryKey: "cafes",
    defaultDurationMinutes: 75,
    estimatedPrice: { amount: 65000, currency: "VND" },
    notes: "Enter with a cafe host; check daily train pass times (~3:30 PM & 7:30 PM).",
  },
  {
    id: "vn-temple-literature",
    name: "Temple of Literature & St. Joseph's Cathedral",
    address: "58 Quoc Tu Giam, Dong Da, Hanoi, Vietnam",
    city: "Hanoi",
    country: "Vietnam",
    lat: 21.0276,
    lng: 105.8355,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 105,
    estimatedPrice: { amount: 70000, currency: "VND" },
    notes: "Vietnam's first national university (1070 AD); pair with lemon tea near St. Joseph's.",
  },
  {
    id: "vn-water-puppet",
    name: "Thang Long Water Puppet Theatre",
    address: "57B Dinh Tien Hoang, Hoan Kiem, Hanoi, Vietnam",
    city: "Hanoi",
    country: "Vietnam",
    lat: 21.0316,
    lng: 105.8535,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 60,
    estimatedPrice: { amount: 200000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/19471-thang-long-water-puppet-show-hanoi/",
    notes: "50-minute traditional water puppet show with live Vietnamese folk instruments.",
  },
  {
    id: "vn-dong-xuan-market",
    name: "Dong Xuan Market & Old Quarter Night Market",
    address: "Dong Xuan, Hoan Kiem, Hanoi, Vietnam",
    city: "Hanoi",
    country: "Vietnam",
    lat: 21.0382,
    lng: 105.8495,
    category: "other",
    listCategoryKey: "shopping",
    defaultDurationMinutes: 105,
    estimatedPrice: { amount: 250000, currency: "VND" },
    notes: "Great for Vietnamese coffee beans, dried mango, silk scarves & street snacks.",
  },
  {
    id: "vn-lotte-sky-hanoi",
    name: "Lotte Center Hanoi Observation Deck (65F)",
    address: "54 Lieu Giai, Ba Dinh, Hanoi, Vietnam",
    city: "Hanoi",
    country: "Vietnam",
    lat: 21.0319,
    lng: 105.8126,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 230000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/16380-lotte-center-observation-deck-hanoi/",
    notes: "Glass Sky Walk floor 272m up; stunning sunset views over West Lake.",
  },

  // =========================================================================
  // VIETNAM — DA NANG
  // =========================================================================
  {
    id: "vn-bana-hills",
    name: "Sun World Ba Na Hills & Golden Bridge",
    address: "Hoa Ninh, Hoa Vang, Da Nang, Vietnam",
    city: "Da Nang",
    country: "Vietnam",
    lat: 15.9977,
    lng: 107.9881,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 360,
    estimatedPrice: { amount: 950000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/13275-ba-na-hills-ticket-da-nang/",
    notes: "Take the first cable car (~7:30 AM) for crowd-free Golden Hand Bridge photos.",
  },
  {
    id: "vn-marble-mountains",
    name: "Marble Mountains (Ngu Hanh Son) & Am Phu Cave",
    address: "81 Huyen Tran Cong Chua, Ngu Hanh Son, Da Nang",
    city: "Da Nang",
    country: "Vietnam",
    lat: 16.0033,
    lng: 108.2633,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 80000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/15740-marble-mountains-lady-buddha-tour-da-nang/",
    notes: "Limestone caves, hidden pagodas & panoramic coastal overlook; glass elevator available.",
  },
  {
    id: "vn-my-khe-son-tra",
    name: "My Khe Beach & Son Tra Peninsula (Lady Buddha)",
    address: "Vo Nguyen Giap / Linh Ung Pagoda, Son Tra, Da Nang",
    city: "Da Nang",
    country: "Vietnam",
    lat: 16.0999,
    lng: 108.2776,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 150,
    estimatedPrice: { amount: 0, currency: "VND" },
    notes: "67m Lady Buddha statue overlooking Da Nang bay; swim at My Khe late afternoon.",
  },
  {
    id: "vn-dragon-bridge-night-market",
    name: "Dragon Bridge Fire Show & Son Tra Night Market",
    address: "Mai Hac De & Ly Nam De, Son Tra, Da Nang",
    city: "Da Nang",
    country: "Vietnam",
    lat: 16.0611,
    lng: 108.2297,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 180000, currency: "VND" },
    notes: "Dragon breathes fire & water Fri–Sun at 9:00 PM; seafood skewers right beside it.",
  },
  {
    id: "vn-han-river-cruise",
    name: "Da Nang Han River Night Cruise",
    address: "Han River Port, 32 Bach Dang, Hai Chau, Da Nang",
    city: "Da Nang",
    country: "Vietnam",
    lat: 16.0772,
    lng: 108.2248,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 60,
    estimatedPrice: { amount: 150000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/18139-han-river-cruise-da-nang/",
    notes: "Glide past illuminated Dragon Bridge & Love Lock Bridge; book 8:30 PM on weekends.",
  },
  {
    id: "vn-mi-quang-ba-mua",
    name: "Mi Quang Ba Mua (Local Da Nang Noodles)",
    address: "19 Tran Binh Trong, Hai Chau, Da Nang, Vietnam",
    city: "Da Nang",
    country: "Vietnam",
    lat: 16.0674,
    lng: 108.2193,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 60,
    estimatedPrice: { amount: 65000, currency: "VND" },
    notes: "Signature turmeric rice noodles topped with shrimp, pork, peanuts & sesame cracker.",
  },
  {
    id: "vn-be-man-seafood",
    name: "Hai San Be Man (My Khe Beachfront Seafood)",
    address: "Lo 8 Vo Nguyen Giap, Son Tra, Da Nang, Vietnam",
    city: "Da Nang",
    country: "Vietnam",
    lat: 16.0739,
    lng: 108.2454,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 320000, currency: "VND" },
    notes: "Pick live clams, garlic-butter prawns & grilled squid by weight; lively group dinner.",
  },
  {
    id: "vn-cong-caphe-danang",
    name: "Cong Caphe (Bach Dang Riverfront Coconut Coffee)",
    address: "98-96 Bach Dang, Hai Chau, Da Nang, Vietnam",
    city: "Da Nang",
    country: "Vietnam",
    lat: 16.0697,
    lng: 108.2245,
    category: "food",
    listCategoryKey: "cafes",
    defaultDurationMinutes: 60,
    estimatedPrice: { amount: 65000, currency: "VND" },
    notes: "Famous blended coconut coffee slushie overlooking Han River & Dragon Bridge.",
  },
  {
    id: "vn-han-market",
    name: "Han Market (Da Nang Souvenirs & Ao Dai)",
    address: "119 Tran Phu, Hai Chau, Da Nang, Vietnam",
    city: "Da Nang",
    country: "Vietnam",
    lat: 16.0684,
    lng: 108.2242,
    category: "other",
    listCategoryKey: "shopping",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 250000, currency: "VND" },
    notes: "2-story market for rattan bags, Trung Nguyen coffee, cashews & 2-hour tailored Ao Dai.",
  },

  // =========================================================================
  // VIETNAM — HOI AN
  // =========================================================================
  {
    id: "vn-hoian-old-town",
    name: "Hoi An Ancient Town & Lantern Boat Ride",
    address: "Minh An Ward, Hoi An, Quang Nam, Vietnam",
    city: "Hoi An",
    country: "Vietnam",
    lat: 15.8774,
    lng: 108.327,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 180,
    estimatedPrice: { amount: 150000, currency: "VND" },
    notes: "Lanterns glow after 6 PM; cross Japanese Covered Bridge & float wish lanterns on Thu Bon River.",
  },
  {
    id: "vn-cam-thanh-basket-boat",
    name: "Cam Thanh Coconut Basket Boat & Cooking Class",
    address: "Cam Thanh Coconut Forest, Hoi An, Vietnam",
    city: "Hoi An",
    country: "Vietnam",
    lat: 15.8758,
    lng: 108.3688,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 180,
    estimatedPrice: { amount: 420000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/16932-cam-thanh-coconut-village-basket-boat-hoi-an/",
    notes: "Paddle bamboo basket boats through nipa palm canals + hands-on banh xeo cooking.",
  },
  {
    id: "vn-hoian-memories-show",
    name: "Hoi An Memories Show & Impression Theme Park",
    address: "200 Nguyen Tri Phuong, Cam Nam, Hoi An, Vietnam",
    city: "Hoi An",
    country: "Vietnam",
    lat: 15.8748,
    lng: 108.3389,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 150,
    estimatedPrice: { amount: 600000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/20560-hoi-an-memories-show-ticket-da-nang/",
    notes: "Open-air spectacle with 500 performers; enter park at 5 PM for mini-shows before 8 PM main show.",
  },
  {
    id: "vn-banh-mi-phuong",
    name: "Banh Mi Phuong",
    address: "2B Phan Chu Trinh, Cam Chau, Hoi An, Vietnam",
    city: "Hoi An",
    country: "Vietnam",
    lat: 15.8789,
    lng: 108.3324,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 45,
    estimatedPrice: { amount: 40000, currency: "VND" },
    notes: "Anthony Bourdain's favorite Hoi An banh mi — order #3 Thap Cam (mixed) with house chili.",
  },
  {
    id: "vn-morning-glory",
    name: "Morning Glory Original (Cao Lau & White Rose)",
    address: "106 Nguyen Thai Hoc, Minh An, Hoi An, Vietnam",
    city: "Hoi An",
    country: "Vietnam",
    lat: 15.8768,
    lng: 108.3279,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 240000, currency: "VND" },
    notes: "Must-try Hoi An specialties: Cao Lau noodles, White Rose dumplings & crispy wontons.",
  },
  {
    id: "vn-mot-faifo-coffee",
    name: "Mot Hoi An Herbal Tea & Faifo Coffee Rooftop",
    address: "130 Tran Phu, Minh An, Hoi An, Vietnam",
    city: "Hoi An",
    country: "Vietnam",
    lat: 15.8777,
    lng: 108.3282,
    category: "food",
    listCategoryKey: "cafes",
    defaultDurationMinutes: 60,
    estimatedPrice: { amount: 60000, currency: "VND" },
    notes: "Sip lotus-petal herbal tea at Mot, then head to Faifo's 3F rooftop for golden-hour tiled roofs.",
  },
  {
    id: "vn-hoian-night-market",
    name: "Hoi An Night Market & Custom Tailors",
    address: "Nguyen Hoang Street, An Hoi Island, Hoi An",
    city: "Hoi An",
    country: "Vietnam",
    lat: 15.8758,
    lng: 108.3249,
    category: "other",
    listCategoryKey: "shopping",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 250000, currency: "VND" },
    notes: "Glow-in-the-dark silk lantern stalls, mango cakes & 24-hour bespoke linen/suit tailors.",
  },

  // =========================================================================
  // VIETNAM — HO CHI MINH CITY (SAIGON)
  // =========================================================================
  {
    id: "vn-cu-chi",
    name: "Cu Chi Tunnels Half-Day Guided Tour",
    address: "Phu Hiep, Cu Chi, Ho Chi Minh City",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    lat: 11.1424,
    lng: 106.4622,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 300,
    estimatedPrice: { amount: 450000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/1398-cu-chi-tunnels-ho-chi-minh-city/",
    notes: "Wear comfy walking shoes and bring mosquito repellent; morning tour beats the heat.",
  },
  {
    id: "vn-mekong-delta",
    name: "Mekong Delta Full-Day Tour (My Tho & Ben Tre)",
    address: "District 1 Pickup → Mekong Delta, Vietnam",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    lat: 10.3541,
    lng: 106.3646,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 480,
    estimatedPrice: { amount: 620000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/1396-mekong-delta-day-tour-ho-chi-minh-city/",
    notes: "Sampan rowboat through coconut canals, tropical fruit orchards & honey tea tasting.",
  },
  {
    id: "vn-saigon-dinner-cruise",
    name: "Saigon River Dinner Cruise",
    address: "Saigon Port, 5 Nguyen Tat Thanh, District 4, HCMC",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    lat: 10.7681,
    lng: 106.7072,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 520000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/14231-saigon-river-dinner-cruise-ho-chi-minh-city/",
    notes: "2-hour evening skyline cruise past Bitexco & Landmark 81 with Vietnamese set dinner.",
  },
  {
    id: "vn-landmark-81",
    name: "Landmark 81 SkyView Observation Deck",
    address: "720A Dien Bien Phu, Binh Thanh, Ho Chi Minh City",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    lat: 10.795,
    lng: 106.7218,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 420000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/25150-landmark-81-skyview-ho-chi-minh-city/",
    notes: "Vietnam's tallest skyscraper (79F–81F); go right before sunset for day-to-night views.",
  },
  {
    id: "vn-war-remnants-palace",
    name: "War Remnants Museum & Independence Palace",
    address: "28 Vo Van Tan, District 3, Ho Chi Minh City",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    lat: 10.7795,
    lng: 106.6921,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 150,
    estimatedPrice: { amount: 105000, currency: "VND" },
    notes: "Essential Saigon history; both landmarks are a 10-minute shaded walk apart.",
  },
  {
    id: "vn-post-office-book-street",
    name: "Saigon Central Post Office, Notre-Dame & Book Street",
    address: "2 Cong Xa Paris, Ben Nghe, District 1, HCMC",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    lat: 10.7799,
    lng: 106.6999,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 0, currency: "VND" },
    notes: "Iconic French-colonial yellow Post Office; browse Nguyen Van Binh Book Street next door.",
  },
  {
    id: "vn-ben-thanh",
    name: "Ben Thanh Market & Saigon Night Eats",
    address: "Le Loi, Ben Thanh, District 1, Ho Chi Minh City",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    lat: 10.7725,
    lng: 106.698,
    category: "other",
    listCategoryKey: "shopping",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 250000, currency: "VND" },
    notes: "Bargain politely for coffee beans, lacquerware & dried snacks; night market outside after 6 PM.",
  },
  {
    id: "vn-pho-hoa",
    name: "Pho Hoa Pasteur",
    address: "260C Pasteur, District 3, Ho Chi Minh City",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    lat: 10.7852,
    lng: 106.6889,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 60,
    estimatedPrice: { amount: 110000, currency: "VND" },
    notes: "Classic Michelin Bib Gourmand Southern-style beef pho loaded with fresh herbs.",
  },
  {
    id: "vn-cafe-apartments",
    name: "The Cafe Apartments (42 Nguyen Hue) & Banh Mi Huynh Hoa",
    address: "42 Nguyen Hue, Ben Nghe, District 1, HCMC",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    lat: 10.7745,
    lng: 106.7037,
    category: "food",
    listCategoryKey: "cafes",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 95000, currency: "VND" },
    notes: "9-story vintage apartment block packed with indie cafes & boutiques overlooking Walking Street.",
  },
  {
    id: "vn-pizza-4ps",
    name: "Pizza 4P's Ben Thanh",
    address: "8 Thu Khoa Huan, District 1, Ho Chi Minh City",
    city: "Ho Chi Minh City",
    country: "Vietnam",
    lat: 10.7736,
    lng: 106.6984,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 350000, currency: "VND" },
    notes: "Reserve online ahead — famous house-made burrata Parma ham pizza & crab tomato pasta.",
  },

  // =========================================================================
  // VIETNAM — SAPA, NINH BINH, PHU QUOC, HUE, DA LAT
  // =========================================================================
  {
    id: "vn-sapa-fansipan",
    name: "Sun World Fansipan Legend Cable Car",
    address: "Nguyen Chi Thanh, Sa Pa, Lao Cai, Vietnam",
    city: "Sapa",
    country: "Vietnam",
    lat: 22.3274,
    lng: 103.8294,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 240,
    estimatedPrice: { amount: 850000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/19961-fansipan-cable-car-ticket-sapa/",
    notes: "Ride to the Roof of Indochina (3,143m); pack a windbreaker even in summer.",
  },
  {
    id: "vn-sapa-cat-cat",
    name: "Cat Cat Village & Muong Hoa Valley Trek",
    address: "San Sa Ho, Sa Pa, Lao Cai, Vietnam",
    city: "Sapa",
    country: "Vietnam",
    lat: 22.3257,
    lng: 103.8304,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 180,
    estimatedPrice: { amount: 150000, currency: "VND" },
    notes: "H'Mong ethnic village, terraced rice fields & Tien Sa waterfall trail.",
  },
  {
    id: "vn-sapa-moana",
    name: "Moana Sapa & Ham Rong Viewpoint",
    address: "68 Violet, Cau May, Sa Pa, Lao Cai, Vietnam",
    city: "Sapa",
    country: "Vietnam",
    lat: 22.3304,
    lng: 103.8453,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 80000, currency: "VND" },
    notes: "Cloud-sea photo viewpoints overlooking Hoang Lien Son range.",
  },
  {
    id: "vn-sapa-salmon-hotpot",
    name: "Sapa Night Market & Salmon Hotpot",
    address: "Dien Bien Phu, Sa Pa, Lao Cai, Vietnam",
    city: "Sapa",
    country: "Vietnam",
    lat: 22.3396,
    lng: 103.8458,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 250000, currency: "VND" },
    notes: "Warm up in cool mountain air with local Sapa sturgeon/salmon hotpot & BBQ skewers.",
  },
  {
    id: "vn-nb-trang-an",
    name: "Trang An Scenic Landscape Boat Tour",
    address: "Trang An Wharf, Hoa Lu, Ninh Binh, Vietnam",
    city: "Ninh Binh",
    country: "Vietnam",
    lat: 20.2506,
    lng: 105.9154,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 180,
    estimatedPrice: { amount: 250000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/13924-ninh-binh-full-day-tour-hanoi/",
    notes: "UNESCO limestone karst grottos; pick Route 2 or 3 for the best caves & river temples.",
  },
  {
    id: "vn-nb-hang-mua",
    name: "Hang Mua (Mua Cave) Dragon Peak Viewpoint",
    address: "Khe Dau Ha, Ninh Xuan, Hoa Lu, Ninh Binh",
    city: "Ninh Binh",
    country: "Vietnam",
    lat: 20.2305,
    lng: 105.9371,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 100000, currency: "VND" },
    notes: "Go early morning or 4 PM for golden light over Tam Coc river.",
  },
  {
    id: "vn-nb-tam-coc",
    name: "Tam Coc River Rowboat & Bich Dong Pagoda",
    address: "Tam Coc Wharf, Ninh Hai, Hoa Lu, Ninh Binh",
    city: "Ninh Binh",
    country: "Vietnam",
    lat: 20.2156,
    lng: 105.9301,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 150,
    estimatedPrice: { amount: 250000, currency: "VND" },
    notes: "Rent a bicycle along flat rice-field lanes between Tam Coc & Bich Dong Pagoda.",
  },
  {
    id: "vn-pq-hon-thom",
    name: "Sun World Hon Thom Nature Park Cable Car",
    address: "An Thoi Station, Sunset Town, Phu Quoc, Vietnam",
    city: "Phu Quoc",
    country: "Vietnam",
    lat: 10.0252,
    lng: 104.0063,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 300,
    estimatedPrice: { amount: 650000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/19697-hon-thom-cable-car-phu-quoc/",
    notes: "World's longest 3-wire sea-crossing cable car + Aquatopia Water Park.",
  },
  {
    id: "vn-pq-vinwonders",
    name: "VinWonders & Vinpearl Safari Phu Quoc",
    address: "Bai Dai, Ganh Dau, Phu Quoc, Vietnam",
    city: "Phu Quoc",
    country: "Vietnam",
    lat: 10.3358,
    lng: 103.8543,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 360,
    estimatedPrice: { amount: 1350000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/43354-vinwonders-phu-quoc-ticket/",
    notes: "Safari in the morning (cooler for animals) + theme park & Sea Shell aquarium afternoon.",
  },
  {
    id: "vn-pq-sunset-town",
    name: "Sunset Town & Kiss Bridge Phu Quoc",
    address: "An Thoi, Phu Quoc, Kien Giang, Vietnam",
    city: "Phu Quoc",
    country: "Vietnam",
    lat: 10.0285,
    lng: 104.0018,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 100000, currency: "VND" },
    notes: "Mediterranean-style seaside town + Kiss of the Sea evening fireworks show.",
  },
  {
    id: "vn-pq-night-market",
    name: "Duong Dong Night Market Seafood",
    address: "6 Bach Dang, Duong Dong, Phu Quoc, Vietnam",
    city: "Phu Quoc",
    country: "Vietnam",
    lat: 10.2152,
    lng: 103.9597,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 260000, currency: "VND" },
    notes: "Grilled sea urchin, coconut ice cream & Phu Quoc pepper snacks.",
  },
  {
    id: "vn-hue-citadel",
    name: "Imperial City of Hue (The Citadel)",
    address: "23 Thang 8, Thuan Hoa, Hue, Vietnam",
    city: "Hue",
    country: "Vietnam",
    lat: 16.4698,
    lng: 107.5784,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 150,
    estimatedPrice: { amount: 200000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/13935-hue-city-day-tour-da-nang/",
    notes: "UNESCO Nguyen Dynasty walled palace; go early to avoid midday sun.",
  },
  {
    id: "vn-hue-thien-mu",
    name: "Thien Mu Pagoda & Perfume River Boat",
    address: "Huong Hoa, Hue, Thua Thien Hue, Vietnam",
    city: "Hue",
    country: "Vietnam",
    lat: 16.4533,
    lng: 107.5453,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 120000, currency: "VND" },
    notes: "Seven-story riverside pagoda + sunset dragon boat along the Perfume River.",
  },
  {
    id: "vn-hue-bun-bo",
    name: "Bun Bo Hue Ba Tuyet & Dong Ba Market",
    address: "47 Nguyen Cong Tru, Phu Hoi, Hue, Vietnam",
    city: "Hue",
    country: "Vietnam",
    lat: 16.4673,
    lng: 107.5955,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 75,
    estimatedPrice: { amount: 65000, currency: "VND" },
    notes: "Rich lemongrass beef noodle soup in its birthplace + Hue banh beo rice cakes.",
  },
  {
    id: "vn-dalat-datanla",
    name: "Datanla New Alpine Coaster & Waterfall",
    address: "QL20 Deo Prenn, Ward 3, Da Lat, Vietnam",
    city: "Da Lat",
    country: "Vietnam",
    lat: 11.9029,
    lng: 108.4494,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 250000, currency: "VND" },
    klookUrl: "https://www.klook.com/activity/40246-datanla-alpine-coaster-da-lat/",
    notes: "2,400m self-controlled forest roller coaster down to Datanla Falls.",
  },
  {
    id: "vn-dalat-crazy-house",
    name: "Crazy House & Xuan Huong Lake",
    address: "03 Huynh Thuc Khang, Ward 4, Da Lat, Vietnam",
    city: "Da Lat",
    country: "Vietnam",
    lat: 11.9347,
    lng: 108.4307,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 80000, currency: "VND" },
    notes: "Whimsical treehouse-inspired architecture + lakeside coffee in crisp highland weather.",
  },
  {
    id: "vn-dalat-night-market",
    name: "Da Lat Night Market (Banh Trang Nuong & Soy Milk)",
    address: "Nguyen Thi Minh Khai, Ward 1, Da Lat, Vietnam",
    city: "Da Lat",
    country: "Vietnam",
    lat: 11.9422,
    lng: 108.4375,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 120000, currency: "VND" },
    notes: "Try Vietnamese grilled rice-paper pizza, warm soy milk & strawberry desserts.",
  },

  // =========================================================================
  // JAPAN (Tokyo, Kyoto, Osaka)
  // =========================================================================
  {
    id: "jp-meiji",
    name: "Meiji Jingu Shrine",
    address: "1-1 Yoyogikamizonocho, Shibuya-ku, Tokyo",
    city: "Tokyo",
    country: "Japan",
    lat: 35.6764,
    lng: 139.6993,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 0, currency: "JPY" },
  },
  {
    id: "jp-tsukiji",
    name: "Tsukiji Outer Market",
    address: "4-16-2 Tsukiji, Chuo City, Tokyo",
    city: "Tokyo",
    country: "Japan",
    lat: 35.6655,
    lng: 139.7707,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 2500, currency: "JPY" },
  },
  {
    id: "jp-shibuya-sky",
    name: "SHIBUYA SKY Observation Deck",
    address: "2-24-12 Shibuya, Shibuya-ku, Tokyo",
    city: "Tokyo",
    country: "Japan",
    lat: 35.6584,
    lng: 139.7022,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 2700, currency: "JPY" },
    klookUrl: "https://www.klook.com/activity/70672-shibuya-sky-tokyo/",
  },
  {
    id: "jp-fushimi",
    name: "Fushimi Inari Taisha",
    address: "68 Fukakusa Yabunouchicho, Fushimi Ward, Kyoto",
    city: "Kyoto",
    country: "Japan",
    lat: 34.9671,
    lng: 135.7727,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 0, currency: "JPY" },
  },
  {
    id: "jp-kinkakuji",
    name: "Kinkaku-ji (Golden Pavilion)",
    address: "1 Kinkakujicho, Kita Ward, Kyoto",
    city: "Kyoto",
    country: "Japan",
    lat: 35.0394,
    lng: 135.7292,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 75,
    estimatedPrice: { amount: 500, currency: "JPY" },
  },
  {
    id: "jp-osaka-castle",
    name: "Osaka Castle Park",
    address: "1-1 Osakajo, Chuo Ward, Osaka",
    city: "Osaka",
    country: "Japan",
    lat: 34.6873,
    lng: 135.5262,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 105,
    estimatedPrice: { amount: 600, currency: "JPY" },
  },
  {
    id: "jp-kuromon",
    name: "Kuromon Ichiba Market",
    address: "2-4-1 Nipponbashi, Chuo Ward, Osaka",
    city: "Osaka",
    country: "Japan",
    lat: 34.6655,
    lng: 135.5064,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 2800, currency: "JPY" },
  },
  {
    id: "jp-usj",
    name: "Universal Studios Japan (1-Day Pass)",
    address: "2-1-33 Sakurajima, Konohana Ward, Osaka",
    city: "Osaka",
    country: "Japan",
    lat: 34.6654,
    lng: 135.4323,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 420,
    estimatedPrice: { amount: 8900, currency: "JPY" },
    klookUrl:
      "https://www.klook.com/activity/46604-universal-studios-japan-e-ticket-osaka-qr-code-direct-entry/",
  },

  // =========================================================================
  // SOUTH KOREA (Seoul, Busan)
  // =========================================================================
  {
    id: "kr-gyeongbokgung",
    name: "Gyeongbokgung Palace & Bukchon Hanok Village",
    address: "161 Sajik-ro, Jongno-gu, Seoul",
    city: "Seoul",
    country: "South Korea",
    lat: 37.5796,
    lng: 126.977,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 150,
    estimatedPrice: { amount: 3000, currency: "KRW" },
    notes: "Free admission if wearing rented Hanbok.",
  },
  {
    id: "kr-myeongdong",
    name: "Myeongdong Night Market & Olive Young Flagship",
    address: "Myeongdong-gil, Jung-gu, Seoul",
    city: "Seoul",
    country: "South Korea",
    lat: 37.5636,
    lng: 126.9827,
    category: "food",
    listCategoryKey: "shopping",
    defaultDurationMinutes: 150,
    estimatedPrice: { amount: 25000, currency: "KRW" },
  },
  {
    id: "kr-n-seoul-tower",
    name: "N Seoul Tower Observatory Ticket",
    address: "105 Namsangongwon-gil, Yongsan-gu, Seoul",
    city: "Seoul",
    country: "South Korea",
    lat: 37.5512,
    lng: 126.9882,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 19500, currency: "KRW" },
    klookUrl: "https://www.klook.com/activity/1842-n-seoul-tower-seoul/",
  },
  {
    id: "kr-seongsu",
    name: "Seongsu-dong Cafes & Pop-up Street",
    address: "Seongsu-dong, Seongdong-gu, Seoul",
    city: "Seoul",
    country: "South Korea",
    lat: 37.5445,
    lng: 127.056,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 18000, currency: "KRW" },
  },
  {
    id: "kr-haeundae-capsule",
    name: "Haeundae Blueline Park Sky Capsule",
    address: "13 Dalmaji-gil 62beon-gil, Haeundae-gu, Busan",
    city: "Busan",
    country: "South Korea",
    lat: 35.1612,
    lng: 129.1704,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 35000, currency: "KRW" },
    notes: "Book Mipo → Cheongsapo sunset slot early.",
  },
  {
    id: "kr-gamcheon",
    name: "Gamcheon Culture Village",
    address: "203 Gamnae 2-ro, Saha-gu, Busan",
    city: "Busan",
    country: "South Korea",
    lat: 35.0975,
    lng: 129.0106,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 0, currency: "KRW" },
  },

  // =========================================================================
  // TAIWAN (Taipei)
  // =========================================================================
  {
    id: "tw-taipei-101",
    name: "Taipei 101 Observatory",
    address: "No. 7, Section 5, Xinyi Rd, Taipei",
    city: "Taipei",
    country: "Taiwan",
    lat: 25.0339,
    lng: 121.5645,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 600, currency: "TWD" },
    klookUrl: "https://www.klook.com/activity/1659-taipei-101-observatory-taipei/",
  },
  {
    id: "tw-raohe",
    name: "Raohe Street Night Market",
    address: "Raohe St, Songshan District, Taipei",
    city: "Taipei",
    country: "Taiwan",
    lat: 25.0509,
    lng: 121.5775,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 450, currency: "TWD" },
    notes: "Must-try Fuzhou black pepper bun right at the entrance!",
  },
  {
    id: "tw-jiufen",
    name: "Jiufen Old Street & Shifen Lantern Day Tour",
    address: "Jishan St, Ruifang District, New Taipei",
    city: "Taipei",
    country: "Taiwan",
    lat: 25.1099,
    lng: 121.8452,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 300,
    estimatedPrice: { amount: 850, currency: "TWD" },
  },
  {
    id: "tw-ximending",
    name: "Ximending Walking District",
    address: "Wanhua District, Taipei",
    city: "Taipei",
    country: "Taiwan",
    lat: 25.0422,
    lng: 121.507,
    category: "other",
    listCategoryKey: "shopping",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 600, currency: "TWD" },
  },

  // =========================================================================
  // THAILAND (Bangkok)
  // =========================================================================
  {
    id: "th-grand-palace",
    name: "Wat Arun & Grand Palace",
    address: "158 Thanon Wang Doem, Bangkok",
    city: "Bangkok",
    country: "Thailand",
    lat: 13.7437,
    lng: 100.4888,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 150,
    estimatedPrice: { amount: 500, currency: "THB" },
  },
  {
    id: "th-chao-phraya",
    name: "Chao Phraya Princess Dinner Cruise",
    address: "ICONSIAM Pier 2, Bangkok",
    city: "Bangkok",
    country: "Thailand",
    lat: 13.7267,
    lng: 100.5105,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 980, currency: "THB" },
    klookUrl: "https://www.klook.com/activity/19432-chao-phraya-princess-cruise-bangkok/",
  },
  {
    id: "th-jodd-fairs",
    name: "Jodd Fairs Night Market & Street Food",
    address: "Rama IX Rd, Huai Khwang, Bangkok",
    city: "Bangkok",
    country: "Thailand",
    lat: 13.7568,
    lng: 100.5665,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 450, currency: "THB" },
  },
  {
    id: "th-platinum",
    name: "Platinum Fashion Mall & Pratunam",
    address: "222 Phetchaburi Rd, Ratchathewi, Bangkok",
    city: "Bangkok",
    country: "Thailand",
    lat: 13.75,
    lng: 100.5397,
    category: "other",
    listCategoryKey: "shopping",
    defaultDurationMinutes: 150,
    estimatedPrice: { amount: 1000, currency: "THB" },
  },

  // =========================================================================
  // SINGAPORE
  // =========================================================================
  {
    id: "sg-gardens",
    name: "Gardens by the Bay (Flower Dome + Cloud Forest)",
    address: "18 Marina Gardens Dr, Singapore",
    city: "Singapore",
    country: "Singapore",
    lat: 1.2816,
    lng: 103.8636,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 150,
    estimatedPrice: { amount: 32, currency: "SGD" },
    klookUrl: "https://www.klook.com/activity/127-gardens-by-the-bay-singapore/",
  },
  {
    id: "sg-uss",
    name: "Universal Studios Singapore 1-Day Ticket",
    address: "8 Sentosa Gateway, Singapore",
    city: "Singapore",
    country: "Singapore",
    lat: 1.254,
    lng: 103.8238,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 360,
    estimatedPrice: { amount: 83, currency: "SGD" },
    klookUrl: "https://www.klook.com/activity/117-universal-studios-singapore/",
  },
  {
    id: "sg-maxwell",
    name: "Maxwell Food Centre (Tian Tian Chicken Rice)",
    address: "1 Kadayanallur St, Singapore",
    city: "Singapore",
    country: "Singapore",
    lat: 1.2803,
    lng: 103.8448,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 60,
    estimatedPrice: { amount: 12, currency: "SGD" },
  },
  {
    id: "sg-jewel",
    name: "Jewel Changi Rain Vortex",
    address: "78 Airport Blvd, Singapore",
    city: "Singapore",
    country: "Singapore",
    lat: 1.3602,
    lng: 103.9898,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 0, currency: "SGD" },
  },

  // =========================================================================
  // HONG KONG
  // =========================================================================
  {
    id: "hk-disneyland",
    name: "Hong Kong Disneyland 1-Day Ticket",
    address: "Lantau Island, Hong Kong",
    city: "Hong Kong",
    country: "Hong Kong",
    lat: 22.313,
    lng: 114.0413,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 420,
    estimatedPrice: { amount: 639, currency: "HKD" },
    klookUrl: "https://www.klook.com/activity/39-hong-kong-disneyland-resort-hong-kong/",
  },
  {
    id: "hk-victoria-peak",
    name: "Victoria Peak Tram & Sky Terrace 428",
    address: "33 Garden Rd, Central, Hong Kong",
    city: "Hong Kong",
    country: "Hong Kong",
    lat: 22.2759,
    lng: 114.1455,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 148, currency: "HKD" },
  },
  {
    id: "hk-dimsum",
    name: "One Dim Sum / Bakehouse Tsim Sha Tsui",
    address: "44 Hankow Rd, Tsim Sha Tsui, Hong Kong",
    city: "Hong Kong",
    country: "Hong Kong",
    lat: 22.2974,
    lng: 114.1707,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 75,
    estimatedPrice: { amount: 120, currency: "HKD" },
  },

  // =========================================================================
  // PHILIPPINES (El Nido, Siargao)
  // =========================================================================
  {
    id: "ph-elnido-tour-a",
    name: "El Nido Island Hopping Tour A (Big Lagoon)",
    address: "El Nido Town Pier, Palawan",
    city: "El Nido",
    country: "Philippines",
    lat: 11.1803,
    lng: 119.3895,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 420,
    estimatedPrice: { amount: 1350, currency: "PHP" },
    klookUrl: "https://www.klook.com/activity/1779-island-hopping-tour-a-palawan/",
  },
  {
    id: "ph-elnido-las-cabanas",
    name: "Las Cabanas Beach Sunset",
    address: "Corong Corong, El Nido, Palawan",
    city: "El Nido",
    country: "Philippines",
    lat: 11.1476,
    lng: 119.3941,
    category: "sight",
    listCategoryKey: "sights",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 300, currency: "PHP" },
  },
  {
    id: "ph-siargao-cloud9",
    name: "Cloud 9 Boardwalk & Surf Lessons",
    address: "General Luna, Siargao Island",
    city: "Siargao",
    country: "Philippines",
    lat: 9.8127,
    lng: 126.1651,
    category: "activity",
    listCategoryKey: "activities",
    defaultDurationMinutes: 120,
    estimatedPrice: { amount: 600, currency: "PHP" },
  },
  {
    id: "ph-siargao-kermit",
    name: "Kermit Siargao Wood-Fired Pizza",
    address: "Tourism Rd, General Luna, Siargao",
    city: "Siargao",
    country: "Philippines",
    lat: 9.7897,
    lng: 126.1615,
    category: "food",
    listCategoryKey: "restaurants",
    defaultDurationMinutes: 90,
    estimatedPrice: { amount: 650, currency: "PHP" },
  },
];

export interface MatchCatalogOptions {
  limit?: number;
  /** When true, places matching the first city in `cities` come first before other trip cities */
  prioritizeFirstCity?: boolean;
}

/**
 * Matches curated places for one or more requested cities/countries,
 * balancing fairly across every requested city (round-robin) so multi-city
 * trips like "Hanoi, Da Nang" get rich coverage for every stop.
 */
export function matchCatalogForCities(
  cities: string[],
  options: MatchCatalogOptions = {}
): CatalogPlace[] {
  const { limit = 16, prioritizeFirstCity = false } = options;
  const cleanedTokens = Array.from(
    new Set(cities.map((c) => c.trim()).filter(Boolean))
  );
  if (cleanedTokens.length === 0) return [];

  // Bucket places per token (preserving city-exact matches before country-level matches)
  const buckets: CatalogPlace[][] = [];
  const countryFallbackBuckets: CatalogPlace[][] = [];

  for (const token of cleanedTokens) {
    const cityDirect: CatalogPlace[] = [];
    const countryWide: CatalogPlace[] = [];

    for (const place of CITY_PLACES_CATALOG) {
      const matchKind = doesPlaceMatchCityToken(place.city, place.country, token);
      if (matchKind === "city") {
        cityDirect.push(place);
      } else if (matchKind === "country") {
        countryWide.push(place);
      }
    }

    if (cityDirect.length > 0) {
      buckets.push(cityDirect);
    } else if (countryWide.length > 0) {
      // Group country-wide matches by city so a "Vietnam" trip gets a balanced mix across Hanoi, Da Nang, Hoi An, HCMC, etc.
      const byCity = new Map<string, CatalogPlace[]>();
      for (const p of countryWide) {
        const list = byCity.get(p.city) ?? [];
        list.push(p);
        byCity.set(p.city, list);
      }
      for (const list of byCity.values()) {
        countryFallbackBuckets.push(list);
      }
    }
  }

  const seen = new Set<string>();
  const result: CatalogPlace[] = [];

  const pushUnique = (place: CatalogPlace) => {
    if (seen.has(place.id) || result.length >= limit) return;
    seen.add(place.id);
    result.push(place);
  };

  if (prioritizeFirstCity && buckets.length > 0) {
    // Lead with up to 8 places from the active city first, then round-robin other trip cities
    const [firstBucket, ...otherBuckets] = buckets;
    for (const p of firstBucket.slice(0, Math.min(8, limit))) {
      pushUnique(p);
    }
    const maxLen = Math.max(0, ...otherBuckets.map((b) => b.length));
    for (let i = 0; i < maxLen && result.length < limit; i++) {
      for (const b of otherBuckets) {
        if (b[i]) pushUnique(b[i]);
      }
    }
    // Fill any remaining slots with the rest of firstBucket
    for (const p of firstBucket) {
      pushUnique(p);
    }
  } else {
    // Balanced round-robin across all requested city buckets
    const activeBuckets = buckets.length > 0 ? buckets : countryFallbackBuckets;
    const maxLen = Math.max(0, ...activeBuckets.map((b) => b.length));
    for (let i = 0; i < maxLen && result.length < limit; i++) {
      for (const b of activeBuckets) {
        if (b[i]) pushUnique(b[i]);
      }
    }
  }

  // If still below limit and we had country-level tokens too, top up from countryFallbackBuckets
  if (result.length < limit && countryFallbackBuckets.length > 0) {
    const maxLen = Math.max(0, ...countryFallbackBuckets.map((b) => b.length));
    for (let i = 0; i < maxLen && result.length < limit; i++) {
      for (const b of countryFallbackBuckets) {
        if (b[i]) pushUnique(b[i]);
      }
    }
  }

  return result;
}
