import { ArrowUpRight } from "lucide-react";
import type { MapLink } from "@/lib/map-links";

/** Directions in a map app, side by side when there's a choice */
export function MapLinks({ links }: { links: MapLink[] }) {
  return (
    <div className="map-links">
      {links.map(({ app, href }) => (
        <a key={app} href={href} target="_blank" rel="noreferrer" aria-label={`Directions in ${app}`}>
          {app}<ArrowUpRight aria-hidden="true" />
        </a>
      ))}
    </div>
  );
}
