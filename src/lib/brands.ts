import type { StaticImageData } from "next/image";
import { CARRIERS } from "@/lib/carriers";
import { RAILWAY_NAMES } from "@/lib/railways";
import airasia from "@/assets/brands/airasia.svg";
import cebu from "@/assets/brands/ceb.svg";
import pal from "@/assets/brands/pal.svg";
// Sources of the newer railway logos: public/licenses/rail-logos.txt
import aonami from "@/assets/rail/aonami.svg";
import eizan from "@/assets/rail/eizan.webp";
import hankyu from "@/assets/rail/hankyu.svg";
import hanshin from "@/assets/rail/hanshin.webp";
import jrcentral from "@/assets/rail/jrcentral.svg";
import jreast from "@/assets/rail/jreast.svg";
import jrhokkaido from "@/assets/rail/jrhokkaido.svg";
import jrkyushu from "@/assets/rail/jrkyushu.svg";
import jrshikoku from "@/assets/rail/jrshikoku.svg";
import jrwest from "@/assets/rail/jrwest.svg";
import keihan from "@/assets/rail/keihan.svg";
import kintetsu from "@/assets/rail/kintetsu.webp";
import kobesubway from "@/assets/rail/kobesubway.webp";
import kyotosubway from "@/assets/rail/kyotosubway.svg";
import linimo from "@/assets/rail/linimo.svg";
import meitetsu from "@/assets/rail/meitetsu.svg";
import nagoyasubway from "@/assets/rail/nagoyasubway.svg";
import nankai from "@/assets/rail/nankai.webp";
import osakamonorail from "@/assets/rail/osakamonorail.svg";
import osakametro from "@/assets/rail/osakametro.svg";
import randen from "@/assets/rail/randen.webp";
import sagano from "@/assets/rail/sagano.svg";

const src = (image: StaticImageData | string) =>
  typeof image === "string" ? image : image.src;

const thumbs = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "") + "/thumbs";
export const KLOOK_LOGO = thumbs + "/brands/klook.webp";

interface Airline {
  id: string;
  name: string;
  logo?: string;
}

const AIRLINES = [
  { id: "cebu", name: "Cebu Pacific", logo: src(cebu), codes: ["5J", "DG"], match: /cebu\s*pac|cebgo/i },
  { id: "pal", name: "Philippine Airlines", logo: src(pal), codes: ["PR", "2P"], match: /philippine airlines|\bpal\b/i },
  { id: "airasia", name: "AirAsia", logo: src(airasia), codes: ["Z2", "AK", "D7", "FD", "XJ", "QZ"], match: /air\s*asia/i },
];
export const AIRLINE_NAMES = AIRLINES.map((a) => a.name);

/** "5J 5038" is Cebu Pacific. Without a known code, the airline's name decides. */
export function airlineOf(flightNumber: string, name: string): Airline {
  const code = flightNumber.trim().toUpperCase().match(/^([A-Z\d]{2})\s*-?\s*\d/)?.[1];
  return (
    AIRLINES.find((a) => code && a.codes.includes(code)) ??
    AIRLINES.find((a) => a.match.test(name)) ?? { id: "plain", name: name.trim() || CARRIERS[code ?? ""] || "" }
  );
}

// The first match wins, so the narrower names come first
const RAILWAYS: Array<[RegExp, StaticImageData | string, string?]> = [
  [/nozomi|hikari|kodama|tokaido shinkansen|jr central|wide view hida/i, jrcentral],
  [/osaka monorail/i, osakamonorail],
  [/nagoya subway|higashiyama line|meijo line|sakura-?dori line/i, nagoyasubway],
  [/meitetsu/i, meitetsu],
  [/aonami/i, aonami],
  [/linimo/i, linimo],
  [/sagano scenic|torokko/i, sagano],
  [/osaka metro|midosuji|osaka subway/i, osakametro],
  [/kyoto subway|karasuma line|tozai line/i, kyotosubway],
  [/kobe subway/i, kobesubway, "kobesubway"],
  [/hankyu/i, hankyu],
  [/hanshin/i, hanshin, "hanshin"],
  [/keihan/i, keihan],
  [/kintetsu/i, kintetsu, "kintetsu"],
  // Hankai has no mark of its own: its logo is the Nankai group's
  [/nankai|hankai|rapi:?t/i, nankai, "nankai"],
  [/randen/i, randen, "randen"],
  [/eizan/i, eizan, "eizan"],
  [/jr west|haruka|special rapid|thunderbird|sanyo shinkansen/i, jrwest],
  [/jr east|narita express|yamanote|tohoku shinkansen|hokuriku shinkansen/i, jreast],
  [/jr kyushu|kyushu shinkansen|yufuin no mori/i, jrkyushu],
  [/jr hokkaido/i, jrhokkaido],
  [/jr shikoku/i, jrshikoku],
];

/** The logo of the railway a ride names, when it is one we know. */
export function railwayLogo(title: string, small = false): string | undefined {
  // A line's name can belong to several cities: Tokyo Metro has a Tozai Line, and so does Kyoto
  const railway = RAILWAY_NAMES.find((name) => title.startsWith(name)) ?? title;
  const found = RAILWAYS.find(([match]) => match.test(railway));
  if (!found) return undefined;
  const [, original, thumbnail] = found;
  return small && thumbnail ? thumbs + "/rail/" + thumbnail + ".webp" : src(original);
}
