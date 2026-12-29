import { Fragment } from "react";
import { ArrowLeftRight } from "lucide-react";
import type { SubwayRide } from "@/lib/transit";

type Legs = Pick<SubwayRide, "legs" | "changes">;

/** The color each line has on its signs and maps: [Seoul, Busan] for the numbered ones */
const NUMBERED: Record<string, [string, string?]> = {
  1: ["#0052a4", "#f06a00"], 2: ["#00a84d", "#81bf48"], 3: ["#ef7c1c", "#bb8c00"], 4: ["#00a5de", "#217dcb"],
  5: ["#996cac"], 6: ["#cd7c2f"], 7: ["#747f00"], 8: ["#e6186c"], 9: ["#bdb092"],
};
const NAMED: Record<string, string> = { AREX: "#0090d2", "Shinbundang Line": "#d4003b", "Gyeongui–Jungang Line": "#77c4a3" };
/** Japan's lines go by a letter on the signs: [color, letter] */
const LETTERED: Record<string, [string, string]> = {
  "Midosuji Line": ["#e5171f", "M"], "Tanimachi Line": ["#522886", "T"], "Yotsubashi Line": ["#0078ba", "Y"], "Chuo Line": ["#019a66", "C"],
  "Sennichimae Line": ["#e44d93", "S"], "Sakaisuji Line": ["#814721", "K"], "Nagahori Tsurumi-ryokuchi Line": ["#a9cc51", "N"],
  "Imazatosuji Line": ["#ee7b1a", "I"], "New Tram": ["#00a0de", "P"],
  "Karasuma Line": ["#3cb371", "K"], "Tozai Line": ["#f2542d", "T"],
  "Higashiyama Line": ["#e9a100", "H"], "Meijo Line": ["#9a3c97", "M"], "Meiko Line": ["#9a3c97", "E"], "Tsurumai Line": ["#0095d9", "T"],
  "Sakura-dori Line": ["#cf2e33", "S"], "Kamiiida Line": ["#d66fa8", "K"],
};

const numberOf = (line: string) => line.match(/^Line (\d+)/)?.[1];
const signOf = (line: string) => numberOf(line) ?? LETTERED[line]?.[1];
export function lineColor(line: string, busan?: boolean) {
  const [seoul, other] = NUMBERED[numberOf(line) ?? ""] ?? [];
  return (busan && other) || seoul || LETTERED[line]?.[0] || NAMED[line] || "var(--accent)";
}

/** "3" in the line's own color, as on the signs */
function LineBadge({ line, busan }: { line: string; busan?: boolean }) {
  return <i className="line-badge" style={{ "--line-color": lineColor(line, busan) } as React.CSSProperties}>{signOf(line) ?? line.replace(/ Line$/, "")}</i>;
}

const isBusan = (operator?: string) => Boolean(operator?.startsWith("Busan"));
const stops = (n: number) => `${n} ${n === 1 ? "stop" : "stops"}`;

/** Each line to take, in order: 3 ⇄ 2. Where to change is in the ride itself */
export function LineTrail({ ride, operator }: { ride: Pick<Legs, "legs">; operator?: string }) {
  return (
    <span className="line-trail" aria-hidden="true">
      {ride.legs.map(({ line }, i) => (
        <Fragment key={i}>
          {i > 0 && <ArrowLeftRight />}
          <LineBadge line={line} busan={isBusan(operator)} />
        </Fragment>
      ))}
    </span>
  );
}

/** What happens between the first station and the last, drawn down the ticket like a line map */
export function RideLegs({ ride, operator }: { ride: Legs; operator?: string }) {
  const busan = isBusan(operator);
  return (
    <ol className="ride-legs" aria-label="Trains and transfers">
      {ride.legs.map((leg, i) => (
        <li key={i} style={{ "--line-color": lineColor(leg.line, busan), "--line-before": i ? lineColor(ride.legs[i - 1].line, busan) : undefined } as React.CSSProperties}>
          {i > 0 && <p data-transfer=""><b>{ride.changes[i - 1]}</b></p>}
          <p><LineBadge line={leg.line} busan={busan} /><span>{signOf(leg.line) ? `${leg.line} · ` : ""}{stops(leg.stops)}{leg.change ? ` · ${leg.change} min transfer` : ""}</span></p>
        </li>
      ))}
    </ol>
  );
}
