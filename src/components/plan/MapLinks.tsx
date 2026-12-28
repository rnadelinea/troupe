import { ArrowUpRight } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { appLink, type MapLink } from "@/lib/map-links";

/** Long enough for the app to open, and for iOS to ask whether it may */
const WAIT = 2500;

function openApp(event: MouseEvent, link: MapLink) {
  // A new tab was asked for
  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
  const app = appLink(link, navigator);
  if (!app) return;
  event.preventDefault();
  if (app.mayFail) {
    const website = setTimeout(() => { stop(); location.assign(link.href); }, WAIT);
    // Troupe went to the back, or iOS is asking, so the app is there
    const stop = () => {
      clearTimeout(website);
      document.removeEventListener("visibilitychange", stop);
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("blur", stop);
    };
    document.addEventListener("visibilitychange", stop);
    window.addEventListener("pagehide", stop);
    window.addEventListener("blur", stop);
  }
  location.assign(app.href);
}

/** Opens directions in the map app where a phone can, else on its website */
export function MapAnchor({ link, className, ariaLabel, children }: {
  link: MapLink;
  className?: string;
  ariaLabel?: string;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      href={link.href}
      target="_blank"
      rel="noreferrer"
      aria-label={ariaLabel ?? `Directions in ${link.app}`}
      onClick={(event) => openApp(event, link)}
    >
      {children}
    </a>
  );
}

/** Directions in a map app, side by side when there's a choice */
export function MapLinks({ links }: { links: MapLink[] }) {
  return (
    <div className="map-links">
      {links.map((link) => <MapAnchor key={link.app} link={link}>{link.app}<ArrowUpRight aria-hidden="true" /></MapAnchor>)}
    </div>
  );
}
