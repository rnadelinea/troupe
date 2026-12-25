import { useLayoutEffect, type ReactNode } from "react";
import { Postcards } from "@/components/Postcards";
import { usePlaceArt } from "@/lib/use-place-art";

const POSTCARDS = ["Kinkaku-ji", "Fushimi Inari Taisha", "Osaka Castle"];

/** The first thing anyone sees, and what's left after the last trip is gone */
export function Welcome({ children }: { children: ReactNode }) {
  const placeArt = usePlaceArt();
  // On a short screen its buttons are a scroll away. The trip they open starts at its top
  useLayoutEffect(() => () => window.scrollTo(0, 0), []);
  return (
    <main className="no-trips winter">
      <Postcards art={POSTCARDS.map(placeArt)} />
      <h1>Where to next?</h1>
      <p>Plan each day, save places and track costs together.</p>
      <div className="grid w-full gap-2.5">{children}</div>
    </main>
  );
}
