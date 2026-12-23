import { createContext, useContext, useEffect, useState } from "react";
import { FLAGS } from "@/components/flags";
import type { SceneTheme } from "@/lib/theme";

/** The country a trip goes to, or null when it isn't one we have a flag for */
export const CoverCountry = createContext<SceneTheme | null>(null);

let risen: SceneTheme | null = null;

/** The emblem of the country's flag, beside a header's title */
export function CoverFlag() {
  const country = useContext(CoverCountry);
  return country && <Emblem key={country} country={country} />;
}

function Emblem({ country }: { country: SceneTheme }) {
  // It rises once per country, not each time a tab brings its own header
  const [rises] = useState(() => risen !== country);
  useEffect(() => {
    risen = country;
  }, [country]);
  const { box, art } = FLAGS[country];
  return (
    <svg className="cover-flag" data-country={country} data-rises={rises ? "" : undefined} viewBox={box} aria-hidden="true">
      {art}
    </svg>
  );
}
