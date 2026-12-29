import type { ReactNode } from "react";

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

/** The same three, peeking over the top of an open code. They stay off its white edge, which scanners need clear */
export function PassPals({ up }: { up: boolean }) {
  const { wear, shades } = SCENES[document.documentElement.dataset.season ?? "winter"] ?? SCENES.winter;
  return (
    <div className="pass-pals" data-up={up ? "" : undefined} aria-hidden="true">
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
      {/* Their hands go over the card's edge, and the rest of them behind it */}
      <div className="pal-hands">
        {wear.map((_, i) => (
          <span key={i}>
            <i />
            <i />
          </span>
        ))}
      </div>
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
