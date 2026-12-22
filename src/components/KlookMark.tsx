import { KLOOK_LOGO } from "@/lib/brands";

export function KlookMark({ label = "Klook" }: { label?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={KLOOK_LOGO} alt={label} className="brand-mark" />;
}
