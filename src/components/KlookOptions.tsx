import { KLOOK_LOGO } from "@/lib/brands";
import { convertToPhp, formatPhp } from "@/lib/currency";
import { KLOOK_CHECKED, klookOptions, type KlookOption } from "@/lib/place-klook";
import { formatDayShortDate } from "@/lib/trip-helpers";
import type { ExchangeRatesState } from "@/types/trip";

/** Sits in the corner of a place's picture when it can be booked on Klook. */
export function KlookBadge({ names }: { names: Array<string | undefined> }) {
  if (!klookOptions(...names).length) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={KLOOK_LOGO} alt="On Klook" className="klook-badge" draggable={false} />;
}

export function KlookOptions({ options, rates }: { options: KlookOption[]; rates: ExchangeRatesState }) {
  return (
    <>
      <ul className="klook-options">
        {options.map((option) => (
          <li key={option.url}>
            <a href={option.url} target="_blank" rel="noreferrer">
              <span>
                {option.label}
                {option.rating && (
                  <small>
                    {option.rating} from {option.reviews} reviews
                  </small>
                )}
              </span>
              <b>{option.usd ? `From ${formatPhp(convertToPhp(option.usd, "USD", rates.toPhp))}` : "See price"}</b>
            </a>
          </li>
        ))}
      </ul>
      <p className="klook-checked">Prices from {formatDayShortDate(KLOOK_CHECKED)}</p>
    </>
  );
}
