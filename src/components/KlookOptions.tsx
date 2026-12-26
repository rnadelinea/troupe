import { KLOOK_LOGO } from "@/lib/brands";
import { convertToPhp, formatHome } from "@/lib/currency";
import { usePlaceDetails } from "@/lib/place-details";
import { KLOOK_CHECKED, klookOptions, type KlookOption } from "@/lib/place-klook";
import { formatDayShortDate } from "@/lib/trip-helpers";
import type { ExchangeRatesState } from "@/types/trip";

/** Sits in the corner of a place's picture when it can be booked on Klook. */
export function KlookBadge({ names, url }: { names: Array<string | undefined>; url?: string }) {
  usePlaceDetails();
  if (!klookOptions(names, url).length) return null;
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
              <b>{option.usd ? `From ${formatHome(convertToPhp(option.usd, "USD", rates.toPhp), rates)}` : "See price"}</b>
            </a>
          </li>
        ))}
      </ul>
      {options.some((option) => option.usd) && (
        <p className="klook-checked">Prices from {formatDayShortDate(KLOOK_CHECKED)}</p>
      )}
    </>
  );
}
