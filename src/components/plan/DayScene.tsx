"use client";

import { useId, type ReactNode } from "react";
import type { SceneTheme } from "@/lib/theme";

// Printed scenes for the top of each day, drawn in a few inks (see styles/scene.css).
// Each one borrows from an art tradition of the country it shows.
// Layers move by their distance: the sun most, the ground not at all.
type Depth = "sky" | "far" | "mid" | "near";

function Layer({ at, children }: { at: Depth; children: ReactNode }) {
  return (
    <g className={`depth depth-${at}`}>
      <g className={`rise rise-${at}`}>{children}</g>
    </g>
  );
}
// Ink fades along the foot of a shape, the way a printer wipes the block.
function Bokashi({ id, from, to = "sky" }: { id: string; from: Depth; to?: Depth }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset=".25" className={`stop-${from}`} />
      <stop offset="1" className={`stop-${to}`} />
    </linearGradient>
  );
}
const rings = (x: number, y: number, sizes: number[]) => sizes.map((r) => <circle key={r} cx={x} cy={y} r={r} />);

// Woodblock print: Fuji in snow behind bands of mist, a torii standing in seigaiha waves.
function Japan({ id }: { id: string }) {
  return (
    <>
      <defs>
        <pattern id={id} width="28" height="14" patternUnits="userSpaceOnUse">
          {[
            [0, 14],
            [28, 14],
            [14, 21],
            [0, 28],
            [28, 28],
          ].map(([x, y]) => (
            <g key={x + "," + y} className="ink-near line-mid">
              {rings(x, y, [13.4, 9, 4.6])}
            </g>
          ))}
        </pattern>
        <Bokashi id={id + "b"} from="mid" to="far" />
      </defs>
      <Layer at="far">
      <path
        fill={`url(#${id}b)`}
        d="M44 160C108 146 150 112 181 62c3-4 6-3 9-1l5 3 6-4 5 3c4-3 7-3 10 1 30 48 68 82 134 116H44Z"
      />
      <path
        className="ink-cap"
        d="M181 62c3-4 6-3 9-1l5 3 6-4 5 3c4-3 7-3 10 1 8 13 16 24 25 34l-12-5-5 10-11-13-7 17-10-16-8 11-6-12-16 8c5-8 10-18 15-28Z"
      />
      </Layer>
      <Layer at="mid">
      <g className="line-sky mist">
        <path d="M30 118h92M66 127h112M238 112h104M214 121h66" />
      </g>
      </Layer>
      <Layer at="near">
      <g className="ink-detail" transform="translate(4 37) scale(.76)">
        <path d="M48 95c14 4 38 4 52 0l1.500 5c-16 3.500-39 3.500-55 0Z" />
        <path d="M55 106h38v3.500H55zM72.500 100h3v7h-3z" />
        <path d="M59 100h4.500l-1.500 48h-5zM85 100h4.500l2 48h-5z" />
      </g>
      <path className="ink-near" d="M0 142c60-9 120-9 180-2s120 7 180-2v52H0Z" />
      <path fill={`url(#${id})`} d="M0 142c60-9 120-9 180-2s120 7 180-2v52H0Z" />
      </Layer>
      <g className="ink-cap snow">
        {[
          [22, 70, 1.6],
          [118, 58, 1.3],
          [146, 88, 1.8],
          [232, 40, 1.4],
          [326, 84, 1.8],
          [344, 48, 1.3],
          [96, 78, 1.1],
          [252, 100, 1.4],
          [14, 104, 1.3],
        ].map(([x, y, r]) => (
          <circle key={x} cx={x} cy={y} r={r} />
        ))}
      </g>
    </>
  );
}

// Dong Son bronze drum for a sun, over the limestone islands and junks of Ha Long Bay.
const star = Array.from({ length: 28 }, (_, i) => {
  const r = i % 2 ? 4.5 : 13;
  const a = (i * Math.PI) / 14 - Math.PI / 2;
  return `${(276 + r * Math.cos(a)).toFixed(1)} ${(66 + r * Math.sin(a)).toFixed(1)}`;
}).join("L");
function Vietnam({ id }: { id: string }) {
  return (
    <>
      <defs>
        <Bokashi id={id + "b"} from="far" />
      </defs>
      <Layer at="far">
      <path
        fill={`url(#${id}b)`}
        d="M0 170V104c8-10 16-14 25-8 8 6 9 18 16 24 5-2 6-24 14-36 8-11 20-10 27 1 8 13 7 34 17 41 14 6 30 6 44 4 8-4 7-20 14-30 7-9 17-8 23 2 6 9 5 20 13 26 12 4 22 1 28-8 6-11 9-19 19-19 11 0 14 12 20 19 8 8 20 9 27 2 9-10 8-32 20-41 11-7 23 0 30 12 6 11 10 20 23 25v58Z"
      />
      </Layer>
      <Layer at="mid">
      <path
        className="ink-mid"
        d="M0 170v-46c10-8 19-4 25 6 5 8 12 12 22 14l22 4v22Zm236 0v-22c14-3 20-9 25-20 6-15 9-34 21-37 13-3 20 12 24 26 3 10 7 14 13 11 8-5 9-19 19-22 9-2 16 3 22 10v54Z"
      />
      <path
        className="line-far ridges"
        d="M283 98c-5 12-6 26-12 38M289 104c1 12 7 22 9 34M340 113c-4 8-4 18-8 25M10 128c2 7 6 11 10 17"
      />
      </Layer>
      <Layer at="near">
      <path className="ink-near" d="M0 146h360v40H0Z" />
      <g transform="translate(-34 43) scale(.72)">
      <g className="boat">
      <g className="ink-detail">
        <path d="M118 143h62c-3 7-7 10-13 10h-35c-7 0-11-4-14-10Z" />
        <path d="M145 141V88c-13 9-22 27-24 47 8 3 16 5 24 6Z" />
        <path d="M149 141V80c15 11 25 30 27 53-8 4-17 7-27 8Z" />
      </g>
      <path
        className="line-near ribs"
        d="M145 101l-13 4M145 114l-19 3M145 127l-23 1M149 95l14 4M149 109l21 3M149 123l26 1"
      />
      </g>
      </g>
      <path
        className="line-mid water"
        d="M14 154h62M92 161h44M186 157h84M284 163h58M226 151h34M36 165h30M150 166h62"
      />
      </Layer>
    </>
  );
}

// Irworobongdo, the folding screen behind the Joseon throne: sun, moon and five peaks above the waves.
const peaks: Array<[Depth, string, string]> = [
  ["far", "M66 160c8-26 14-66 26-84 9-12 20-9 27 4 11 22 17 56 25 80Z", "M104 78c-3 24-10 48-18 74M109 84c2 24 8 46 14 66"],
  ["far", "M216 160c8-24 14-58 25-80 7-13 18-16 27-4 12 18 18 58 26 84Z", "M256 78c3 24 10 48 18 74M251 84c-2 24-8 46-14 66"],
  ["mid", "M122 160c12-32 20-84 38-106 13-14 27-14 40 0 18 22 26 74 38 106Z", "M180 47c0 34-2 70-3 104M170 54c-3 32-12 66-22 98M190 54c3 32 12 66 22 98"],
  ["mid", "M-14 160c10-22 18-46 34-60 10-7 20-5 28 5 14 17 22 38 30 55Z", "M36 102c0 18-4 34-8 48M42 108c6 14 11 28 17 42"],
  ["mid", "M282 160c8-17 16-38 30-55 8-10 18-12 28-5 16 14 24 38 34 60Z", "M324 102c0 18 4 34 8 48M318 108c-6 14-11 28-17 42"],
];
const swell = (y: number, shift: number) =>
  `M${-30 + shift} 186V${y}` +
  Array.from({ length: 14 }, () => "q15 -15 30 0").join("") +
  "V186Z";
function Pine({ x, flip = false }: { x: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} 0) scale(${flip ? -1 : 1} 1)`} className="ink-detail">
      <path d="M12 160c-1-20 7-30 3-46-2-8-1-14 3-20l3 2c-3 6-3 11-1 18 4 16-3 28-1 46Z" />
      <path d="M-4 104c2-8 12-10 18-7 4-6 15-6 19 0 7-1 11 4 11 8-14 4-34 4-48-1ZM-8 125c2-7 10-9 16-6 5-5 13-4 17 1 5 0 8 3 8 6-13 3-29 3-41-1ZM4 86c2-7 10-9 15-6 5-4 13-2 15 4-9 4-21 5-30 2Z" />
    </g>
  );
}
function Korea({ id }: { id: string }) {
  return (
    <>
      <defs>
        <Bokashi id={id + "far"} from="far" />
        <Bokashi id={id + "mid"} from="mid" to="far" />
      </defs>
      {(["far", "mid"] as const).map((at) => (
        <Layer key={at} at={at}>
          <g transform="translate(0 36) scale(1 .78)">
            {peaks
              .filter(([layer]) => layer === at)
              .map(([, shape, folds]) => (
                <g key={shape}>
                  <path fill={`url(#${id}${at})`} d={shape} />
                  <path className={(at === "far" ? "line-mid" : "line-far") + " ridges"} d={folds} />
                </g>
              ))}
          </g>
        </Layer>
      ))}
      <Layer at="near">
      <g transform="translate(0 42) scale(1 .74)">
        <Pine x={20} />
        <Pine x={340} flip />
      </g>
      <path className="ink-near" d={swell(150, 0)} />
      <path className="line-far swell" d={swell(150, 0)} />
      <path className="ink-near" d={swell(160, -15)} />
      <path className="line-far swell" d={swell(160, -15)} />
      </Layer>
    </>
  );
}

// What hangs in each sky.
const Sun = () => <circle className="ink-sun" cx="276" cy="66" r="28" />;
const skies = {
  japan: () => (
    <g className="disc">
      <Sun />
    </g>
  ),
  vietnam: () => (
      <g className="disc">
        <circle className="ink-sun" cx="276" cy="66" r="31" />
        <g className="line-sky drum">
          {rings(276, 66, [16, 18.5, 25, 27.5])}
          <circle className="drum-teeth" cx="276" cy="66" r="21.700" />
        </g>
        <path className="ink-sky" d={`M${star}Z`} />
      </g>
  ),
  korea: () => (
    <>
      <circle className="ink-sun" cx="236" cy="66" r="14" />
      <circle className="ink-cap" cx="124" cy="66" r="14" />
    </>
  ),
};
const scenes = { japan: Japan, vietnam: Vietnam, korea: Korea };
export function DayScene({ theme }: { theme: SceneTheme }) {
  const id = "art" + useId().replace(/\W/g, "");
  const Scene = scenes[theme];
  const Sky = skies[theme];
  return (
    <svg className="ticket-art" viewBox="0 20 360 150" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <Layer at="sky">
        <Sky />
      </Layer>
      <Scene id={id} />
    </svg>
  );
}
