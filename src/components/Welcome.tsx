import type { ReactNode } from "react";
import { PlaceIcon } from "@/components/PlaceIcon";
import { placeArt } from "@/lib/place-art";

const POSTCARDS = ["Kinkaku-ji", "Fushimi Inari Taisha", "Osaka Castle"];

/** The first thing anyone sees, and what's left after the last trip is gone */
export function Welcome({ children }: { children: ReactNode }) {
  return (
    <main className="no-trips winter">
      <div className="postcards" aria-hidden="true">
        {POSTCARDS.map((name) => {
          const art = placeArt(name);
          return art && <span key={name}><PlaceIcon art={art} /></span>;
        })}
      </div>
      <h1>Where to next?</h1>
      <p>Plan each day, save places and see the budget, together on everyone’s phone.</p>
      <div className="grid w-full gap-2.5">{children}</div>
    </main>
  );
}
