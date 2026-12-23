import { CURRENCY_META, SUPPORTED_CURRENCIES } from "@/lib/currency";
import type { CurrencyCode } from "@/types/trip";

export function CurrencySelect({ value, onChange, ...rest }: {
  value: CurrencyCode;
  onChange: (code: CurrencyCode) => void;
} & Omit<React.ComponentProps<"select">, "value" | "onChange">) {
  return (
    <select {...rest} value={value} onChange={(e) => onChange(e.target.value as CurrencyCode)}>
      {SUPPORTED_CURRENCIES.map((code) => (
        <option key={code} value={code}>
          {CURRENCY_META[code].label}
        </option>
      ))}
    </select>
  );
}
