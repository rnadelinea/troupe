import type { BudgetValue, CurrencyCode, ExchangeRatesState } from "@/types/trip";

export const CURRENCY_META: Record<
  CurrencyCode,
  { symbol: string; label: string; decimals: number }
> = {
  PHP: { symbol: "₱", label: "Philippine Peso", decimals: 0 },
  JPY: { symbol: "¥", label: "Japanese Yen", decimals: 0 },
  KRW: { symbol: "₩", label: "South Korean Won", decimals: 0 },
  USD: { symbol: "$", label: "US Dollar", decimals: 2 },
  SGD: { symbol: "S$", label: "Singapore Dollar", decimals: 2 },
  THB: { symbol: "฿", label: "Thai Baht", decimals: 0 },
  TWD: { symbol: "NT$", label: "New Taiwan Dollar", decimals: 0 },
  HKD: { symbol: "HK$", label: "Hong Kong Dollar", decimals: 0 },
  EUR: { symbol: "€", label: "Euro", decimals: 2 },
  GBP: { symbol: "£", label: "British Pound", decimals: 2 },
  AUD: { symbol: "A$", label: "Australian Dollar", decimals: 2 },
  VND: { symbol: "₫", label: "Vietnamese Dong", decimals: 0 },
};

export const SUPPORTED_CURRENCIES = Object.keys(CURRENCY_META) as CurrencyCode[];

/** Sensible fallback FX rates (1 unit of currency -> PHP) when offline */
export const FALLBACK_RATES_TO_PHP: Record<CurrencyCode, number> = {
  PHP: 1,
  JPY: 0.375,
  KRW: 0.041,
  USD: 58.2,
  SGD: 43.4,
  THB: 1.71,
  TWD: 1.8,
  HKD: 7.48,
  EUR: 61.5,
  GBP: 73.6,
  AUD: 37.8,
  VND: 0.0023,
};

export const INITIAL_EXCHANGE_RATES: ExchangeRatesState = {
  home: "PHP",
  base: "PHP",
  toPhp: { ...FALLBACK_RATES_TO_PHP },
  updatedAt: new Date().toISOString(),
  source: "fallback",
};

export function convertToPhp(
  amount: number,
  currency: CurrencyCode,
  rates: Record<CurrencyCode, number>
): number {
  const rate = rates[currency] ?? FALLBACK_RATES_TO_PHP[currency] ?? 1;
  return amount * rate;
}

export function getBudgetPhpPerPerson(
  budget: BudgetValue | null | undefined,
  travelerCount: number,
  rates: Record<CurrencyCode, number>
): number {
  if (!budget || !Number.isFinite(budget.amount) || budget.amount <= 0) return 0;
  const phpAmount = convertToPhp(budget.amount, budget.currency, rates);
  const safeCount = Math.max(1, travelerCount);
  return budget.unit === "group_total" ? phpAmount / safeCount : phpAmount;
}

export function getBudgetPhpGroupTotal(
  budget: BudgetValue | null | undefined,
  travelerCount: number,
  rates: Record<CurrencyCode, number>
): number {
  if (!budget || !Number.isFinite(budget.amount) || budget.amount <= 0) return 0;
  const phpAmount = convertToPhp(budget.amount, budget.currency, rates);
  const safeCount = Math.max(1, travelerCount);
  return budget.unit === "per_person" ? phpAmount * safeCount : phpAmount;
}

export function formatCurrency(amount: number, currency: CurrencyCode): string {
  const meta = CURRENCY_META[currency];
  const rounded =
    meta.decimals === 0 ? Math.round(amount) : Math.round(amount * 100) / 100;
  return `${meta.symbol}${rounded.toLocaleString("en-PH", {
    minimumFractionDigits: meta.decimals === 0 ? 0 : rounded % 1 === 0 ? 0 : 2,
    maximumFractionDigits: meta.decimals,
  })}`;
}

/** Totals are added up in pesos and shown in the currency this person chose */
export function formatHome(php: number, { home, toPhp }: Pick<ExchangeRatesState, "home" | "toPhp">): string {
  return formatCurrency(php / convertToPhp(1, home, toPhp), home);
}

const HOME_KEY = "troupe_currency_v1";
export function savedCurrency(): CurrencyCode | null {
  try {
    const code = localStorage.getItem(HOME_KEY) as CurrencyCode | null;
    return code && code in CURRENCY_META ? code : null;
  } catch {
    return null;
  }
}
export function saveCurrency(code: CurrencyCode) {
  try {
    localStorage.setItem(HOME_KEY, code);
  } catch {
    // The choice lasts until the app closes
  }
}

const ZONE_CURRENCY: Array<[RegExp, CurrencyCode]> = [
  [/^Asia\/Manila$/, "PHP"],
  [/^(Asia\/Tokyo|Japan)$/, "JPY"],
  [/^(Asia\/Seoul|ROK)$/, "KRW"],
  [/^(Asia\/Singapore|Singapore)$/, "SGD"],
  [/^Asia\/Bangkok$/, "THB"],
  [/^(Asia\/Taipei|ROC)$/, "TWD"],
  [/^(Asia\/Hong_Kong|Hongkong)$/, "HKD"],
  [/^Asia\/(Ho_Chi_Minh|Saigon)$/, "VND"],
  [/^Australia\//, "AUD"],
  [/^(Europe\/(London|Belfast|Jersey|Guernsey|Isle_of_Man)|GB)$/, "GBP"],
  [
    /^Europe\/(Amsterdam|Andorra|Athens|Berlin|Bratislava|Brussels|Busingen|Dublin|Helsinki|Lisbon|Ljubljana|Luxembourg|Madrid|Malta|Monaco|Paris|Podgorica|Riga|Rome|San_Marino|Sofia|Tallinn|Vatican|Vienna|Vilnius|Zagreb)$/,
    "EUR",
  ],
];

/** Where the phone is set to says more than its language: many are left in US English */
export function guessCurrency(timeZone: string): CurrencyCode {
  return ZONE_CURRENCY.find(([zone]) => zone.test(timeZone))?.[1] ?? "USD";
}
