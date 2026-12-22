// The color of the sky through a typical day. It sets the mood; it isn't a sunrise table.
type Rgb = [number, number, number];
const NIGHT: Rgb = [47, 64, 105];
const DAWN: Rgb = [240, 172, 134];
const DAY: Rgb = [143, 193, 222];
const DUSK: Rgb = [229, 122, 80];
const SKY: Array<[number, Rgb]> = [
  [0, NIGHT],
  [330, NIGHT],
  [400, DAWN],
  [500, DAY],
  [960, DAY],
  [1050, DUSK],
  [1140, NIGHT],
  [1440, NIGHT],
];

function skyAt(minutes: number): string {
  const next = Math.max(1, SKY.findIndex(([at]) => at >= minutes));
  const [[a, from], [b, to]] = [SKY[next - 1], SKY[next]];
  const share = Math.max(0, Math.min(1, (minutes - a) / (b - a)));
  return `rgb(${from.map((c, i) => Math.round(c + (to[i] - c) * share)).join(" ")})`;
}

export function skyBetween(from: number, to: number): string {
  const inside = SKY.map(([at]) => at).filter((at) => at > from && at < to);
  const steps = [from, ...inside, to].map(
    (at) => `${skyAt(at)} ${Math.round(((at - from) / (to - from)) * 100)}%`
  );
  return `linear-gradient(${steps.join(", ")})`;
}
