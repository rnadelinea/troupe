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

const numberOf = (line: string) => line.match(/^Line (\d+)/)?.[1];
export function lineColor(line: string, busan?: boolean) {
  const [seoul, other] = NUMBERED[numberOf(line) ?? ""] ?? [];
  return (busan && other) || seoul || NAMED[line] || "var(--accent)";
}

/** "3" in the line's own color, as on the signs */
function LineBadge({ line, busan }: { line: string; busan?: boolean }) {
  return <i className="line-badge" style={{ "--line-color": lineColor(line, busan) } as React.CSSProperties}>{numberOf(line) ?? line.replace(/ Line$/, "")}</i>;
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
          <p><LineBadge line={leg.line} busan={busan} /><span>{numberOf(leg.line) ? `${leg.line} · ` : ""}{stops(leg.stops)}{leg.change ? ` · ${leg.change} min transfer` : ""}</span></p>
        </li>
      ))}
    </ol>
  );
}
