import { NextResponse } from "next/server";
import { FALLBACK_RATES_TO_PHP, SUPPORTED_CURRENCIES } from "@/lib/currency";
import type { CurrencyCode, ExchangeRatesState } from "@/types/trip";

export async function GET() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch("https://open.er-api.com/v6/latest/PHP", {
      signal: controller.signal,
      next: { revalidate: 21600 },
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`FX upstream HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      result?: string;
      rates?: Record<string, number>;
      time_last_update_utc?: string;
    };

    if (data.result !== "success" || !data.rates) {
      throw new Error("Unexpected FX response format");
    }

    const toPhp: Record<CurrencyCode, number> = { ...FALLBACK_RATES_TO_PHP };
    for (const code of SUPPORTED_CURRENCIES) {
      if (code === "PHP") {
        toPhp.PHP = 1;
        continue;
      }
      // Upstream gives 1 PHP = X foreign; invert to get 1 foreign = Y PHP
      const foreignPerPhp = data.rates[code];
      if (typeof foreignPerPhp === "number" && foreignPerPhp > 0) {
        toPhp[code] = Number((1 / foreignPerPhp).toFixed(6));
      }
    }

    const payload: ExchangeRatesState = {
      base: "PHP",
      toPhp,
      updatedAt: new Date().toISOString(),
      source: "live",
    };

    return NextResponse.json(payload);
  } catch {
    const fallback: ExchangeRatesState = {
      base: "PHP",
      toPhp: { ...FALLBACK_RATES_TO_PHP },
      updatedAt: new Date().toISOString(),
      source: "fallback",
    };
    return NextResponse.json(fallback);
  }
}
