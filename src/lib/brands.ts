import type { StaticImageData } from "next/image";
import { CARRIERS } from "@/lib/carriers";
import { RAILWAY_NAMES } from "@/lib/railways";
import airasia from "@/assets/brands/airasia.svg";
import cebu from "@/assets/brands/ceb.svg";
import pal from "@/assets/brands/pal.svg";
// Sources of the newer railway logos: public/licenses/rail-logos.txt
import airportraillink from "@/assets/rail/airportraillink.svg";
import alishan from "@/assets/rail/alishan.webp";
import aonami from "@/assets/rail/aonami.svg";
import arex from "@/assets/rail/arex.svg";
import bangkokmrt from "@/assets/rail/bangkokmrt.svg";
import bts from "@/assets/rail/bts.svg";
import busanmetro from "@/assets/rail/busanmetro.svg";
import daegumetro from "@/assets/rail/daegumetro.webp";
import eizan from "@/assets/rail/eizan.webp";
import gimhae from "@/assets/rail/gimhae.svg";
import hankyu from "@/assets/rail/hankyu.svg";
import hanoimetro from "@/assets/rail/hanoimetro.svg";
import hanshin from "@/assets/rail/hanshin.webp";
import hcmcmetro from "@/assets/rail/hcmcmetro.webp";
import hktramways from "@/assets/rail/hktramways.svg";
import incheonsubway from "@/assets/rail/incheonsubway.webp";
import jrcentral from "@/assets/rail/jrcentral.svg";
import jreast from "@/assets/rail/jreast.svg";
import jrhokkaido from "@/assets/rail/jrhokkaido.svg";
import jrkyushu from "@/assets/rail/jrkyushu.svg";
import jrshikoku from "@/assets/rail/jrshikoku.svg";
import jrwest from "@/assets/rail/jrwest.svg";
import kaohsiung from "@/assets/rail/kaohsiung.svg";
import keihan from "@/assets/rail/keihan.svg";
import kintetsu from "@/assets/rail/kintetsu.webp";
import kliaekspres from "@/assets/rail/kliaekspres.svg";
import kobesubway from "@/assets/rail/kobesubway.webp";
import korail from "@/assets/rail/korail.webp";
import ktm from "@/assets/rail/ktm.svg";
import ktx from "@/assets/rail/ktx.svg";
import kyotosubway from "@/assets/rail/kyotosubway.svg";
import linimo from "@/assets/rail/linimo.svg";
import lrt1 from "@/assets/rail/lrt1.webp";
import lrt2 from "@/assets/rail/lrt2.svg";
import macaulrt from "@/assets/rail/macaulrt.svg";
import meitetsu from "@/assets/rail/meitetsu.svg";
import mrt3 from "@/assets/rail/mrt3.webp";
import mtr from "@/assets/rail/mtr.svg";
import nagoyasubway from "@/assets/rail/nagoyasubway.svg";
import nankai from "@/assets/rail/nankai.webp";
import newtaipei from "@/assets/rail/newtaipei.svg";
import osakametro from "@/assets/rail/osakametro.svg";
import osakamonorail from "@/assets/rail/osakamonorail.svg";
import peaktram from "@/assets/rail/peaktram.webp";
import randen from "@/assets/rail/randen.webp";
import rapidkl from "@/assets/rail/rapidkl.svg";
import sagano from "@/assets/rail/sagano.svg";
import sentosaexpress from "@/assets/rail/sentosaexpress.svg";
import seoulsubway from "@/assets/rail/seoulsubway.webp";
import shinbundang from "@/assets/rail/shinbundang.svg";
import singaporemrt from "@/assets/rail/singaporemrt.svg";
import srtredline from "@/assets/rail/srtredline.webp";
import taichung from "@/assets/rail/taichung.svg";
import taipeimetro from "@/assets/rail/taipeimetro.svg";
import taiwanrailway from "@/assets/rail/taiwanrailway.svg";
import taoyuanmetro from "@/assets/rail/taoyuanmetro.svg";
import thairailway from "@/assets/rail/thairailway.webp";
import thsr from "@/assets/rail/thsr.svg";
import vietnamrailways from "@/assets/rail/vietnamrailways.svg";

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

/** The rest of Asia's go by the exact name, since many cities have an MRT or a Line 1 */
const ASIA = new Map<string, [StaticImageData | string, string?]>(Object.entries({
  "Seoul Subway": [seoulsubway, "seoulsubway"],
  "Busan Metro": [busanmetro],
  "Daegu Metro": [daegumetro, "daegumetro"],
  "Incheon Subway": [incheonsubway, "incheonsubway"],
  AREX: [arex],
  KTX: [ktx],
  Korail: [korail, "korail"],
  "Shinbundang Line": [shinbundang],
  "Busan-Gimhae Light Rail": [gimhae],
  "Taipei Metro": [taipeimetro],
  "Kaohsiung Metro": [kaohsiung],
  "Taichung MRT": [taichung],
  "New Taipei Metro": [newtaipei],
  "Taoyuan Metro": [taoyuanmetro],
  "Taiwan High Speed Rail": [thsr],
  "Taiwan Railway": [taiwanrailway],
  "Alishan Forest Railway": [alishan, "alishan"],
  "Hanoi Metro": [hanoimetro],
  "Ho Chi Minh City Metro": [hcmcmetro, "hcmcmetro"],
  "Vietnam Railways": [vietnamrailways],
  "BTS Skytrain": [bts],
  "Bangkok MRT": [bangkokmrt],
  "Airport Rail Link": [airportraillink],
  "SRT Red Line": [srtredline, "srtredline"],
  "State Railway of Thailand": [thairailway, "thairailway"],
  "Singapore MRT": [singaporemrt],
  "Sentosa Express": [sentosaexpress],
  "Rapid KL": [rapidkl],
  "KLIA Ekspres": [kliaekspres],
  KTM: [ktm],
  MTR: [mtr],
  "Hong Kong Tramways": [hktramways],
  "Peak Tram": [peaktram, "peaktram"],
  "Macau LRT": [macaulrt],
  "LRT-1": [lrt1, "lrt1"],
  "LRT-2": [lrt2],
  "MRT-3": [mrt3, "mrt3"],
}));

/** The logo of the railway a ride names, when it is one we know. */
export function railwayLogo(title: string, small = false): string | undefined {
  // A line's name can belong to several cities: Tokyo Metro has a Tozai Line, and so does Kyoto
  const railway = RAILWAY_NAMES.find((name) => title.startsWith(name)) ?? title;
  const found = ASIA.get(railway) ?? RAILWAYS.find(([match]) => match.test(railway))?.slice(1);
  if (!found) return undefined;
  const [original, thumbnail] = found as [StaticImageData | string, string?];
  return small && thumbnail ? thumbs + "/rail/" + thumbnail + ".webp" : src(original);
}
