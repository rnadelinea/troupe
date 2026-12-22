import { NextResponse } from "next/server";
import type { CurrencyCode, PlaceCategory } from "@/types/trip";

export interface KlookCatalogItem {
  id: string;
  title: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  price: number;
  currency: CurrencyCode;
  durationMinutes: number;
  category: PlaceCategory;
  klookUrl: string;
  note?: string;
}

const KLOOK_CATALOG: KlookCatalogItem[] = [
  {
    id: "25300",
    title: "teamLab Planets TOKYO Ticket",
    city: "Tokyo",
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
    id: "46604",
    title: "Universal Studios Japan (USJ) 1-Day Studio Pass",
    city: "Osaka",
    address: "2-1-33 Sakurajima, Konohana Ward, Osaka",
    lat: 34.6654,
    lng: 135.4323,
    price: 8900,
    currency: "JPY",
    durationMinutes: 420,
    category: "activity",
    klookUrl:
      "https://www.klook.com/activity/46604-universal-studios-japan-e-ticket-osaka-qr-code-direct-entry/",
    note: "Direct QR entry; Express Pass sold separately",
  },
  {
    id: "14122",
    title: "Kyoto Kimono Rental & Hair Styling (Higashiyama)",
    city: "Kyoto",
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
    id: "1842",
    title: "N Seoul Tower Observatory Ticket",
    city: "Seoul",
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
    id: "109393",
    title: "Japan 5G Unlimited eSIM (5 Days)",
    city: "Tokyo",
    address: "Instant QR eSIM Delivery",
    lat: 35.6762,
    lng: 139.6503,
    price: 14.5,
    currency: "USD",
    durationMinutes: 30,
    category: "other",
    klookUrl: "https://www.klook.com/activity/109393-japan-esim-high-speed-internet-qr-code-voucher/",
    note: "Activate before departure via QR code",
  },
  {
    id: "1779",
    title: "El Nido Island Hopping Tour A (Big Lagoon)",
    city: "El Nido",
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

function detectCurrency(raw?: string): CurrencyCode {
  const upper = (raw ?? "").toUpperCase();
  const allowed: CurrencyCode[] = [
    "PHP",
    "JPY",
    "KRW",
    "USD",
    "SGD",
    "THB",
    "TWD",
    "HKD",
    "EUR",
    "GBP",
    "AUD",
    "VND",
  ];
  return allowed.includes(upper as CurrencyCode) ? (upper as CurrencyCode) : "PHP";
}

async function tryScrapeKlookPage(url: string): Promise<{
  title?: string;
  price?: number;
  currency?: CurrencyCode;
} | null> {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes("klook.com")) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    clearTimeout(timer);
    if (!res.ok) return null;

    const html = await res.text();

    let title: string | undefined;
    let price: number | undefined;
    let currency: CurrencyCode | undefined;

    // 1. Parse JSON-LD product/offer price if present
    const ldMatches = html.matchAll(
      /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
    );
    for (const m of ldMatches) {
      try {
        const json = JSON.parse(m[1].trim());
        const items = Array.isArray(json) ? json : [json];
        for (const obj of items) {
          if (obj?.name && !title) title = String(obj.name);
          const offer = Array.isArray(obj?.offers) ? obj.offers[0] : obj?.offers;
          const rawPrice = offer?.lowPrice ?? offer?.price;
          if (rawPrice && !price) {
            const num = Number(String(rawPrice).replace(/[^0-9.]/g, ""));
            if (Number.isFinite(num) && num > 0) price = num;
          }
          if (offer?.priceCurrency && !currency) {
            currency = detectCurrency(String(offer.priceCurrency));
          }
        }
      } catch {
        // ignore malformed json-ld block
      }
    }

    // 2. Fallback to og:title
    if (!title) {
      const og = html.match(
        /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
      );
      if (og?.[1]) {
        title = og[1].replace(/\s*[-|]\s*Klook.*$/i, "").trim();
      }
    }

    if (title || price) {
      return { title, price, currency };
    }
    return null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      url?: string;
      query?: string;
      cityHint?: string;
    };

    // Mode 1: Pasted Klook URL lookup (also used by "Re-fetch from Klook")
    if (body.url && body.url.trim().length > 0) {
      const rawUrl = body.url.trim();
      const activityId = extractKlookId(rawUrl);
      const catalogMatch = KLOOK_CATALOG.find(
        (item) =>
          (activityId && item.id === activityId) ||
          item.klookUrl.toLowerCase() === rawUrl.toLowerCase()
      );

      const scraped = await tryScrapeKlookPage(rawUrl);

      if (scraped?.price) {
        return NextResponse.json({
          mode: "url",
          fetchStatus: "live-html",
          fetchedAt: new Date().toISOString(),
          result: {
            id: activityId ?? `klook-${Date.now()}`,
            title: scraped.title ?? catalogMatch?.title ?? titleFromKlookUrl(rawUrl),
            city: catalogMatch?.city ?? body.cityHint ?? "Tokyo",
            address:
              catalogMatch?.address ??
              `See Klook voucher (${body.cityHint || "Destination"})`,
            lat: catalogMatch?.lat ?? 35.6762,
            lng: catalogMatch?.lng ?? 139.6503,
            price: scraped.price,
            currency: scraped.currency ?? catalogMatch?.currency ?? "PHP",
            durationMinutes: catalogMatch?.durationMinutes ?? 120,
            category: catalogMatch?.category ?? "activity",
            klookUrl: rawUrl,
            note: catalogMatch?.note ?? "Live price fetched from Klook listing",
          } satisfies KlookCatalogItem,
        });
      }

      if (catalogMatch) {
        return NextResponse.json({
          mode: "url",
          fetchStatus: "catalog-match",
          fetchedAt: new Date().toISOString(),
          result: {
            ...catalogMatch,
            klookUrl: rawUrl,
          },
        });
      }

      // Graceful fallback for arbitrary Klook URLs when bot-protected
      const inferredTitle = scraped?.title ?? titleFromKlookUrl(rawUrl);
      return NextResponse.json({
        mode: "url",
        fetchStatus: "slug-parse",
        fetchedAt: new Date().toISOString(),
        message:
          "Klook page is bot-protected; extracted title & link. Enter or verify the latest price from Klook.",
        result: {
          id: activityId ?? `klook-${Date.now()}`,
          title: inferredTitle,
          city: body.cityHint ?? "Tokyo",
          address: `Klook Activity (${body.cityHint || "Verify location"})`,
          lat: 35.6762,
          lng: 139.6503,
          price: 1500,
          currency: "PHP",
          durationMinutes: 120,
          category: "activity",
          klookUrl: rawUrl,
          note: "Check live package options on Klook — editable anytime",
        } satisfies KlookCatalogItem,
      });
    }

    // Mode 2: Klook activity search
    const q = (body.query ?? "").trim().toLowerCase();
    const cityHint = (body.cityHint ?? "").trim().toLowerCase();

    const filtered = KLOOK_CATALOG.filter((item) => {
      if (!q) {
        return cityHint
          ? item.city.toLowerCase().includes(cityHint) || true
          : true;
      }
      const haystack = `${item.title} ${item.city} ${item.address} ${item.note ?? ""}`.toLowerCase();
      return q.split(/\s+/).every((token) => haystack.includes(token));
    }).sort((a, b) => {
      if (!cityHint) return 0;
      const aMatch = a.city.toLowerCase().includes(cityHint) ? 1 : 0;
      const bMatch = b.city.toLowerCase().includes(cityHint) ? 1 : 0;
      return bMatch - aMatch;
    });

    const klookSearchUrl = `https://www.klook.com/en-PH/search/result/?query=${encodeURIComponent(
      body.query?.trim() || body.cityHint || "Tokyo"
    )}`;

    return NextResponse.json({
      mode: "search",
      fetchedAt: new Date().toISOString(),
      results: filtered.slice(0, 10),
      klookSearchUrl,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to complete Klook lookup" },
      { status: 400 }
    );
  }
}
