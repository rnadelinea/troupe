import type { ReactNode } from "react";
import { Postcards } from "@/components/Postcards";
import { placeArt } from "@/lib/place-art";

const POSTCARDS = ["Kinkaku-ji", "Fushimi Inari Taisha", "Osaka Castle"].map(placeArt);

/** The first thing anyone sees, and what's left after the last trip is gone */
export function Welcome({ children }: { children: ReactNode }) {
  return (
    <main className="no-trips winter">
      <Postcards art={POSTCARDS} />
      <h1>Where to next?</h1>
      <p>Plan each day, save places and see the budget, together on everyone’s phone.</p>
      <div className="grid w-full gap-2.5">{children}</div>
    </main>
  );
}
