/** What rides cost on a given day, from public/transit/fares.json. scripts/check-fares.mjs keeps it up to date. */
import type { BusKind } from "@/lib/buses";
import type { Network } from "@/lib/transit";

/** Each set of fares counts from its day until the next one's. `hold`: they changed, but the sources don't agree on what to */
type Since<T> = Array<{ from: string } & (T | { hold: true })>;

export interface Fares {
  /** When each was last read and found right */
  checked: Record<string, string>;
  /** `base` is the lowest fare. Busan has only one other, `far`. Japan's cities have a few, by distance */
  subway: Record<string, Since<{ base: number; far?: number } | { tiers: number[] }>>;
  bus: Record<string, Since<Record<BusKind, number>>>;
}

/** Checked weekly. After this many days without, a fare could have changed unseen, so it isn't shown */
const FRESH_DAYS = 30;

const isFresh = (checked: string | undefined, today: string) =>
  Boolean(checked) && Date.parse(today) - Date.parse(checked!) <= FRESH_DAYS * 86_400_000;

function on<T>(list: Since<T> | undefined, date: string): T | undefined {
  const now = list?.filter(({ from }) => from <= date).at(-1);
  return now && !("hold" in now) ? (now as T) : undefined;
}

const today = () => new Date().toISOString().slice(0, 10);

/** The network with that day's fares, and none where nobody can say. Times stay either way */
export function priced(net: Network, slug: string, fares: Fares | undefined, date: string, now = today()): Network {
  const subway = isFresh(fares?.checked[`${slug}-subway`], now) ? on(fares?.subway[slug], date) : undefined;
  const bus = isFresh(fares?.checked[`${slug}-bus`], now) ? on(fares?.bus[slug], date) : undefined;
  return {
    ...net,
    fares: subway && "tiers" in subway ? { ...net.fares, tiers: subway.tiers } : subway ? {
      ...net.fares, base: subway.base, step: subway.far ? subway.far - subway.base : net.fares.step,
      // Every fare has always gone up by as much as the lowest one, except on railways that set their own
      moved: subway.base !== net.fares.base,
    } : { ...net.fares, rows: [] },
    buses: net.buses && { ...net.buses, fares: bus },
  };
}
