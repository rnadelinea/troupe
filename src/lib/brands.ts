import type { StaticImageData } from "next/image";
import airasia from "@/assets/brands/airasia.svg";
import cebu from "@/assets/brands/ceb.svg";
import klook from "@/assets/brands/klook.webp";
import pal from "@/assets/brands/pal.svg";
import eizan from "@/assets/rail/eizan.webp";
import hankyu from "@/assets/rail/hankyu.svg";
import hanshin from "@/assets/rail/hanshin.webp";
import jrcentral from "@/assets/rail/jrcentral.svg";
import jrwest from "@/assets/rail/jrwest.svg";
import keihan from "@/assets/rail/keihan.svg";
import kintetsu from "@/assets/rail/kintetsu.webp";
import kobesubway from "@/assets/rail/kobesubway.webp";
import kyotosubway from "@/assets/rail/kyotosubway.svg";
import nankai from "@/assets/rail/nankai.webp";
import osakametro from "@/assets/rail/osakametro.svg";
import randen from "@/assets/rail/randen.webp";

const src = (image: StaticImageData | string) =>
  typeof image === "string" ? image : image.src;

export const KLOOK_LOGO = src(klook);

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
    AIRLINES.find((a) => a.match.test(name)) ?? { id: "plain", name: name.trim() }
  );
}

// The first match wins, so the narrower names come first
const RAILWAYS: Array<[RegExp, StaticImageData | string]> = [
  [/nozomi|hikari|kodama|tokaido shinkansen|jr central|wide view hida/i, jrcentral],
  [/osaka metro|midosuji|osaka subway/i, osakametro],
  [/kyoto subway|karasuma line|tozai line/i, kyotosubway],
  [/kobe subway/i, kobesubway],
  [/hankyu/i, hankyu],
  [/hanshin/i, hanshin],
  [/keihan/i, keihan],
  [/kintetsu/i, kintetsu],
  [/nankai|rapi:?t/i, nankai],
  [/randen/i, randen],
  [/eizan/i, eizan],
  [/jr west|haruka|special rapid|thunderbird|sanyo shinkansen/i, jrwest],
];

/** The logo of the railway a ride names, when it is one we know. */
export function railwayLogo(title: string): string | undefined {
  const found = RAILWAYS.find(([match]) => match.test(title))?.[1];
  return found && src(found);
}
