import type { ReactNode } from "react";
import type { Season } from "@/lib/season";

/** What red, amber and blue wear, drawn on a 22 by 22 body, and the one thing they play with */
type Scene = { wear: [ReactNode, ReactNode, ReactNode]; shades?: ReactNode; thing: ReactNode };

const SCENES: Record<string, Scene> = {
  // A blossom and a sprout. The butterfly is the prop
  spring: {
    wear: [(
      <>
        <g transform="translate(16.5 2.8)">
          <ellipse cx="0" cy="-2.5" rx="1.8" ry="2.5" fill="#f7b6c6" transform="rotate(0)"/>
          <ellipse cx="0" cy="-2.5" rx="1.8" ry="2.5" fill="#f7b6c6" transform="rotate(72)"/>
          <ellipse cx="0" cy="-2.5" rx="1.8" ry="2.5" fill="#f7b6c6" transform="rotate(144)"/>
          <ellipse cx="0" cy="-2.5" rx="1.8" ry="2.5" fill="#f7b6c6" transform="rotate(216)"/>
          <ellipse cx="0" cy="-2.5" rx="1.8" ry="2.5" fill="#f7b6c6" transform="rotate(288)"/>
          <circle r="1.5" fill="#efa23e"/>
        </g>
      </>
    ), null, (
      <>
        <g className="pal-sprout">
          <path d="M11 1.5C11-1 10.8-2.5 11-4.5" stroke="#4d9a5b" strokeWidth="1.4" strokeLinecap="round"/>
          <path d="M11-4C7-3.5 4.5-6 4.5-8.5 8.5-9 11-7 11-4z" fill="#62b371"/>
          <path d="M11-4C11-7.5 13.5-10 17.5-9.5 17.5-6 15-3.5 11-4z" fill="#4d9a5b"/>
        </g>
      </>
    )],
    thing: (
      <>
        <g transform="translate(11 11)">
          <g className="pal-wing">
            <path d="M0 1C-2-5-8-5-7-1-6.5 1.5-3 2 0 1zM0 1C-3 1.5-5.5 3-4 5-2.5 6-.5 4 0 1z" fill="#a78bd0"/>
          </g>
          <g className="pal-wing">
            <path d="M0 1C2-5 8-5 7-1 6.5 1.5 3 2 0 1zM0 1C3 1.5 5.5 3 4 5 2.5 6 .5 4 0 1z" fill="#a78bd0"/>
          </g>
          <path d="M0-1.5V4" stroke="var(--accent)" strokeWidth="1.1" strokeLinecap="round"/>
        </g>
      </>
    ),
  },
  // A swim ring, a straw hat and sunglasses, with a beach ball
  summer: {
    wear: [(
      <>
        <path d="M.8 15.6C5 19.3 17 19.3 21.2 15.6" stroke="#ffdf8c" strokeWidth="4.6" strokeLinecap="round"/>
        <path d="M.8 15.6C5 19.3 17 19.3 21.2 15.6" stroke="#36a3a0" strokeWidth="4.6" strokeDasharray="3.6 3.6" strokeDashoffset="-1"/>
      </>
    ), (
      <>
        <path d="M4.8 3.5C4.8-5 17.2-5 17.2 3.5z" fill="#e9cf94"/>
        <path d="M4.7 1h12.6v2.5H4.7z" fill="#cf3f2a"/>
        <ellipse cx="11" cy="4" rx="13" ry="2.1" fill="#dcbc78"/>
      </>
    ), null],
    // These move with blue's eyes
    shades: (
      <>
        <path d="M1.5 8.6 20.5 8.6" stroke="#f7e6c4" strokeWidth="1.3"/>
        <path d="M2.7 8h7.3v2.6a3.65 3.65 0 0 1-7.3 0zM12 8h7.3v2.6a3.65 3.65 0 0 1-7.3 0z" fill="#1b2230" stroke="#f7e6c4" strokeWidth="1"/>
        <path d="M4.5 11 6.5 9M13.8 11l2-2" stroke="#fff" strokeWidth=".9" strokeLinecap="round" opacity=".7"/>
      </>
    ),
    thing: (
      <>
        <g transform="translate(11 11)">
          <circle r="5.6" fill="#fff"/>
          <path d="M0-5.6A5.6 5.6 0 0 1 4.85-2.8L0 0zM4.85 2.8A5.6 5.6 0 0 1 0 5.6L0 0zM-4.85 2.8A5.6 5.6 0 0 1-4.85-2.8L0 0z" fill="#cf3f2a"/>
          <path d="M4.85-2.8A5.6 5.6 0 0 1 4.85 2.8L0 0z" fill="#efa23e"/>
          <path d="M0 5.6A5.6 5.6 0 0 1-4.85 2.8L0 0zM-4.85-2.8A5.6 5.6 0 0 1 0-5.6L0 0z" fill="#36a3a0"/>
          <circle r="1.1" fill="#fff"/>
        </g>
      </>
    ),
  },
  // An acorn cap and a beret. The leaf starts on blue
  autumn: {
    wear: [(
      <>
        <path d="M11-3.5C11-5.5 11.5-6.5 12.8-7.3" stroke="#6d4327" strokeWidth="1.7" strokeLinecap="round"/>
        <path d="M1.5 5C1.5-6 20.5-6 20.5 5 17 6.8 5 6.8 1.5 5z" fill="#8b5a35"/>
        <path d="M4 1.5C8 3.3 14 3.3 18 1.5M6.5-1.5C9.5-.4 12.5-.4 15.5-1.5" stroke="#a97449" strokeWidth="1" strokeLinecap="round"/>
      </>
    ), (
      <>
        <path d="M10.5-3.5 11.3-5.5" stroke="#7c2f3c" strokeWidth="1.5" strokeLinecap="round"/>
        <path d="M3 3.8C-1.5 1.5 3-4 10-4S23-1.5 20 3C18.5 5 6 5.3 3 3.8z" fill="#9c3f4d"/>
        <path d="M4.5 4C8 5 15 4.9 18.5 3.7" stroke="#7c2f3c" strokeWidth="1.3" strokeLinecap="round"/>
      </>
    ), null],
    thing: (
      <>
        <g transform="translate(11 11)">
          <path d="M0-6 1.5-3.2 4.2-4.4 3.7-1.5 6-.4 3.3 1.4 3.6 3.3.5 2.8V5.5h-1V2.8l-3.1.5.3-1.9L-6-.4l2.3-1.1-.5-2.9 2.7 1.2z" fill="#e0672f"/>
        </g>
      </>
    ),
  },
  // A bobble hat, a scarf and earmuffs, and a heart
  winter: {
    wear: [(
      <>
        <circle cx="11" cy="-4.8" r="2.8" fill="#f7e6c4"/>
        <path d="M2.4 4.5C2.4-6.5 19.6-6.5 19.6 4.5z" fill="#2f7d6b"/>
        <rect x="1.3" y="2" width="19.4" height="4" rx="2" fill="#f7e6c4"/>
      </>
    ), (
      <>
        <path className="pal-scarf" d="M14.8 16h4l.6 6.5h-4z" fill="#a92f1e"/>
        <path d="M1.3 15.2C5 18.6 17 18.6 20.7 15.2" stroke="#cf3f2a" strokeWidth="3.6" strokeLinecap="round"/>
      </>
    ), (
      <>
        <path d="M.6 8C.6-4 21.4-4 21.4 8" stroke="var(--accent)" strokeWidth="1.6"/>
        <circle cx=".2" cy="9.5" r="3.5" fill="#f7b6c6"/>
        <circle cx="21.8" cy="9.5" r="3.5" fill="#f7b6c6"/>
      </>
    )],
    thing: (
      <>
        <path d="M11 15C5.5 11.5 7 7 9.2 7 10.4 7 11 8.2 11 8.6 11 8.2 11.6 7 12.8 7 15 7 16.5 11.5 11 15z" fill="#ee7f93"/>
      </>
    ),
  },
};

const Wear = ({ children }: { children: ReactNode }) => (
  <svg className="pal-wear" viewBox="0 0 22 22" fill="none">{children}</svg>
);

/** On a card's edge only their heads show, so what's worn low sits higher, and nobody goes without */
const WRAPPED_UP: Scene["wear"] = [
  SCENES.winter.wear[0],
  <g key="scarf" transform="translate(0 -2.6)">{SCENES.winter.wear[1]}</g>,
  SCENES.winter.wear[2],
];

/** A frangipani, white with a yellow heart */
const FRANGIPANI = (
  <>
    {[0, 72, 144, 216, 288].map((turn) => (
      <ellipse key={turn} cy="-3" rx="2.1" ry="3" fill="#fff" stroke="#f2dcc0" strokeWidth=".4" transform={`rotate(${turn})`} />
    ))}
    <circle r="1.9" fill="#f6c445" />
  </>
);

const ON_CARD: Record<Season, Scene["wear"]> = {
  winter: WRAPPED_UP,
  mild: WRAPPED_UP,
  // A hibiscus, a straw hat with a frangipani, and a palm tuft over the sunglasses
  sunny: [
    <g key="hibiscus" transform="translate(16.5 2)">
      {[0, 72, 144, 216, 288].map((turn) => (
        <ellipse key={turn} cy="-3" rx="2.5" ry="3.1" fill="#f58ca5" stroke="#d95f7f" strokeWidth=".5" transform={`rotate(${turn})`} />
      ))}
      <path d="M0 0 3.4-4.4" stroke="#f6c445" strokeWidth="1.3" strokeLinecap="round" />
    </g>,
    <g key="hat">
      {SCENES.summer.wear[1]}
      <g transform="translate(16 1.6) scale(.62)">{FRANGIPANI}</g>
    </g>,
    <g key="palm" strokeWidth="2" strokeLinecap="round">
      <path d="M11 1C8-4 4-4.5 1.5-1.500M11 1C14-4 18-4.5 20.5-1.5" stroke="#4d9a5b" />
      <path d="M11 1C10-5 7.5-8 4.5-7.500M11 1C12-5 14.5-8 17.5-7.5" stroke="#62b371" />
    </g>,
  ],
  // Under a big leaf, in a rain hat, and under an umbrella
  rainy: [
    <g key="leaf" transform="rotate(-8 11 0)">
      <path d="M-3 2.500C0-7 15-9 25.5-1 18 3.5 5 5-3 2.500z" fill="#4d9a5b" />
      <path d="M-3 2.500C6 0 16-2 25.5-1M7 .3 5.5-3.600M13-1 12-5.200M8 .2 9.5 3.600M14-1 16 2.6" stroke="#8fd09a" strokeWidth=".9" strokeLinecap="round" />
    </g>,
    <g key="hat">
      <path d="M4 3.500C4-6.5 18-6.5 18 3.500z" fill="#ffd84d" />
      <path d="M-1.5 5.200C3 1.6 19 1.6 23.5 5.2 17 6.8 5 6.8-1.5 5.200z" fill="#f2bd2b" />
      <path d="M8-2.200C9-3.2 10-3.6 11.5-3.7" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" opacity=".7" />
    </g>,
    <g key="umbrella">
      <path d="M11 3V-11" stroke="#6d4327" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M-2.5-.5C-1.5-13 23.5-13 24.5-.5 21-2.5 18-2.5 15.5-.5 12.5-2.5 9.5-2.5 6.5-.5 4-2.5 1-2.5-2.5-.5z" fill="#ee7f93" />
      <path d="M6.5-.5C6.5-5 8.5-8.5 11-9.7 13.5-8.5 15.5-5 15.5-.5 12.5-2.5 9.5-2.5 6.5-.5z" fill="#fbd3da" />
    </g>,
  ],
  spring: [
    SCENES.spring.wear[0],
    <g key="crown">
      {[3.4, 7, 11, 15, 18.6].map((x, i) => (
        <g key={x} transform={`translate(${x} ${[4.4, 1.4, 0.2, 1.4, 4.4][i]})`}>
          <circle r="2.3" fill={i % 2 ? "#fff" : "#f7b6c6"} />
          <circle r=".9" fill={i % 2 ? "#f7b6c6" : "#cf3f2a"} />
        </g>
      ))}
    </g>,
    SCENES.spring.wear[2],
  ],
  summer: [<g key="ring" transform="translate(0 -2.2)">{SCENES.summer.wear[0]}</g>, SCENES.summer.wear[1], SCENES.summer.wear[2]],
  autumn: [
    SCENES.autumn.wear[0],
    SCENES.autumn.wear[1],
    <g key="leaf" transform="translate(4 -9.5) rotate(14 11 11)">{SCENES.autumn.thing}</g>,
  ],
};

/** Snow, petals, leaves, bubbles or rain, and hearts where winter has no snow: a few drift past as the friends arrive, and then no more */
const DRIFT = [
  [8, 0, 1], [38, 0.35, 0.7], [66, 0.1, 0.85], [92, 0.55, 1.1], [118, 0.25, 0.75], [144, 0, 0.9], [168, 0.45, 0.65],
] as const;
const PIECE: Record<Season, ReactNode> = {
  winter: <circle cx="11" cy="11" r="4.5" fill="#fff" />,
  spring: <path d="M11 4.5c4.5 2 5.5 7.5 0 13-5.5-5.5-4.5-11 0-13z" fill="#f7b6c6" />,
  summer: <circle cx="11" cy="11" r="5.5" fill="#ffffff2e" stroke="#ffffffb8" strokeWidth="1.3" />,
  autumn: SCENES.autumn.thing,
  mild: SCENES.winter.thing,
  sunny: <g transform="translate(11 11)">{FRANGIPANI}</g>,
  rainy: <path d="M11 3C13.5 8 15 10.5 15 13.5a4 4 0 0 1-8 0C7 10.5 8.5 8 11 3z" fill="#bfe3f7" />,
};

/**
 * The same three, holding on to the top of a card. They stay off its white edge, which scanners need clear.
 * They climb up the first time and pop up after that. Then they keep still until they're touched
 */
export function PassPals({ up, season, climb = false }: { up: boolean; season: Season; climb?: boolean }) {
  const shades = season === "summer" || season === "sunny" ? SCENES.summer.shades : undefined;
  return (
    <div className="pass-pals" data-up={up ? (climb ? "climb" : "pop") : undefined} data-weather={season} aria-hidden="true">
      {ON_CARD[season].map((clothes, i) => (
        <div key={i} className={`pal pal-${i}`}>
          <span className="pal-body" />
          <span className="pal-eyes">
            <i />
            <i />
            {i === 2 && shades && <Wear>{shades}</Wear>}
          </span>
          {clothes && <Wear>{clothes}</Wear>}
        </div>
      ))}
      {/* Their hands go over the card's edge, and the rest of them behind it */}
      <div className="pal-hands">
        {[0, 1, 2].map((i) => (
          <span key={i}>
            <i />
            <i />
          </span>
        ))}
      </div>
      {climb && up && (
        <div className="pal-drift">
          {DRIFT.map(([x, delay, size]) => (
            <svg key={x} viewBox="0 0 22 22" fill="none" style={{ left: x - 11, width: 20 * size, animationDelay: `${delay}s` }}>
              {PIECE[season]}
            </svg>
          ))}
        </div>
      )}
    </div>
  );
}

/** The startup screen. All four seasons are in the page, and the one in `data-season` shows */
export function Opening() {
  return (
    <div className="opening" role="status">
      <span className="sr-only">Opening Troupe</span>
      {Object.entries(SCENES).map(([season, { wear, shades, thing }]) => (
        <div key={season} className={`troupe troupe-${season}`} aria-hidden="true">
          {wear.map((clothes, i) => (
            <div key={i} className={`pal pal-${i}`}>
              <span className="pal-body" />
              <span className="pal-eyes">
                <i />
                <i />
                {i === 2 && shades && <Wear>{shades}</Wear>}
              </span>
              {clothes && <Wear>{clothes}</Wear>}
            </div>
          ))}
          <svg className="troupe-thing" viewBox="0 0 22 22" fill="none">{thing}</svg>
        </div>
      ))}
    </div>
  );
}
