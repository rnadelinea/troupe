// Works out how the startup characters and the loading dots move, and writes it as CSS keyframes.
// Run it after changing a scene: node scripts/opening-scenes.mjs
import fs from "node:fs";

const SIZE = 22;
/** The scenes wait for the startup screen to fade in, so nobody misses the start */
const WAIT = "0.4s";
const STEP = 1 / 480;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, b) => ((a % b) + b) % b;
const mix = (a, b, u) => a + (b - a) * u;

// Red is eager: small and springy. Amber is curious: looks around most. Blue is sleepy: big and heavy
const WHO = [
  { size: 0.94, weight: 0.95, gaze: 1.1 },
  { size: 1, weight: 0.85, gaze: 1.3 },
  { size: 1.08, weight: 1.25, gaze: 0.6 },
];
const RED = 0, AMBER = 1, BLUE = 2;

/** One jump: from time a to b, from x0 to x1, h high. dx is how far it goes sideways before bouncing back */
const hop = (a, b, x0, x1, h, more = {}) => ({ a, b, x0, x1, h, ...more });
const near = (thing, x, y, rate) => {
  thing.x += (x - thing.x) * Math.min(1, rate * STEP);
  thing.y += (y - thing.y) * Math.min(1, rate * STEP);
};

// x is where each one stands, in the order red, amber, blue.
// nudge pushes them, look says what they watch, and thing moves the scene's one prop
const SCENES = {
  // Red and amber jump into each other, then amber and blue. The butterfly has to keep moving
  spring: {
    time: 3.6,
    x: [18, 48, 78],
    hops: [
      [hop(0.22, 0.74, 0, 0, 19, { dx: 4.4 })],
      [hop(0.22, 0.74, 0, 0, 19, { dx: -4.4 }), hop(1.62, 2.14, 0, 0, 17, { dx: 3.6 })],
      [hop(1.62, 2.14, 0, 0, 15, { dx: -3.6 })],
    ],
    nudge(o, t, at) {
      if (o.i !== BLUE && at(0.48)) o.leanV += o.i ? -2.2 : 2.2;
      if (o.i !== RED && at(1.88)) o.leanV += o.i === AMBER ? 2.2 : -2.2;
    },
    look(o, t, face, thing) {
      if (o.i === RED) return t < 0.5 || t > 3.1 ? face(AMBER) : thing;
      if (o.i === AMBER) return t < 0.5 || t > 3.2 ? face(RED) : t > 1.2 && t < 1.9 ? face(BLUE) : thing;
      return t < 1 || t > 3 ? [48, 14] : t < 1.9 ? face(AMBER) : thing;
    },
    thing(b, t, top) {
      const head = top(AMBER), flutter = Math.sin(t * 9) * 2.5;
      if (t < 0.3 || t > 2.95) near(b, head.x, head.y + 2.5, 18);
      else if (t < 1.3) near(b, 62 + flutter, 52 + flutter, 5);
      else if (t < 2.2) near(b, 34 - flutter, 56 + flutter, 4.5);
      else near(b, head.x + flutter, head.y + 3 + Math.abs(flutter), 6);
      b.turn = clamp((b.x - head.x) * 1.2, -16, 16);
    },
  },
  // They keep a beach ball up. Blue lets it bounce off its head
  summer: {
    time: 3.1,
    x: [18, 48, 78],
    hops: [[hop(0.12, 0.5, 0, 0, 8)], [hop(0.86, 1.24, 0, 0, 7)], []],
    nudge(o, t, at) {
      if (o.i === BLUE && at(1.78)) { o.squashV -= 1.3; o.leanV -= 1.4; }
    },
    look: (o, t, face, thing) => thing,
    thing(ball, t) {
      const touches = [[0.31, 18, 34.5], [1.05, 48, 38.5], [1.78, 78, 29.5], [3.41, 18, 34.5]];
      const now = t < 0.31 ? t + 3.1 : t;
      const k = now < 1.05 ? 0 : now < 1.78 ? 1 : 2;
      const [a, x0, y0] = touches[k], [b, x1, y1] = touches[k + 1], u = (now - a) / (b - a);
      ball.x = mix(x0, x1, u);
      ball.y = mix(y0, y1, u) + 4 * [15, 15, 27][k] * u * (1 - u);
      ball.turn = now < 1.78 ? ((now - 0.31) / 1.47) * 300 : 300 - ((now - 1.78) / 1.63) * 300;
    },
  },
  // Red bumps blue awake, the leaf flies up, and everyone watches it land back
  autumn: {
    time: 4,
    x: [18, 78, 48],
    hops: [
      [hop(0.22, 0.48, 0, 3, 5), hop(0.6, 0.82, 3, 7.6, 7), hop(3.05, 3.33, 7.6, 0, 7)],
      [hop(1.2, 1.52, 0, 0, 8), hop(1.6, 1.86, 0, 0, 5)],
      [hop(0.84, 1.28, 0, 0, 14, { startled: true })],
    ],
    nudge(o, t, at) {
      if (o.i === BLUE && at(0.83)) o.leanV -= 2.6;
      if (o.i === BLUE && at(2.8)) o.squashV -= 1.3;
      if (o.i === RED && at(0.83)) o.leanV += 1.6;
    },
    look(o, t, face, thing) {
      if (o.i === BLUE) return t < 0.82 || t > 3.5 ? [48, 9] : t < 1.05 ? face(RED) : thing;
      return t < 0.84 || t > 3 ? face(BLUE) : thing;
    },
    thing(leaf, t, top) {
      const head = top(BLUE);
      if (t < 0.86 || t >= 2.8) {
        leaf.x = head.x + 1;
        leaf.y = head.y + 0.5;
        leaf.turn += (14 - leaf.turn) * Math.min(1, STEP * 12);
      } else if (t < 1.3) {
        const u = (t - 0.86) / 0.44;
        leaf.x = 49 + u * 3;
        leaf.y = mix(24, 64, 1 - (1 - u) ** 2);
        leaf.turn = 14 + u * 200;
      } else {
        const u = (t - 1.3) / 1.5, drift = Math.sin(u * Math.PI * 3);
        leaf.x = mix(52, 49, u) + drift * 9 * (1 - u);
        leaf.y = mix(64, 24.3, u);
        leaf.turn = 214 + u * 160 + drift * 20;
        if (t + STEP >= 2.8) leaf.turn -= 360;
      }
    },
  },
  // The two on the ends shuffle in and cuddle blue
  winter: {
    time: 4.2,
    x: [13, 83, 48],
    hops: [
      [hop(0.22, 0.46, 0, 5.5, 5), hop(0.54, 0.78, 5.5, 11, 5), hop(3.1, 3.34, 11, 5.5, 5), hop(3.42, 3.66, 5.5, 0, 5)],
      [hop(0.36, 0.6, 0, -5.5, 5), hop(0.68, 0.92, -5.5, -11, 5), hop(3.22, 3.46, -11, -5.5, 5), hop(3.54, 3.78, -5.5, 0, 5)],
      [],
    ],
    nudge(o, t, at) {
      if (o.i === BLUE && at(0.78)) o.leanV -= 0.8;
      if (o.i === BLUE && at(0.92)) o.leanV += 0.8;
      if (t <= 0.98 || t >= 3) return 0;
      return Math.sin((t - 1) * Math.PI * 1.9) * 0.055 + [-0.15, 0.15, 0][o.i];
    },
    look(o, t, face) {
      if (o.i !== BLUE) return face(BLUE);
      return t > 0.2 && t < 0.7 ? face(RED) : t >= 0.7 && t < 1.1 ? face(AMBER) : t > 3.2 ? face(t < 3.7 ? RED : AMBER) : [48, 12];
    },
    thing(heart, t) {
      const u = clamp((t - 1.15) / 1.6, 0, 1);
      heart.x = 48 + Math.sin(u * 7) * 1.5;
      heart.y = 33 + u * 17;
      heart.turn = Math.sin(u * 7) * 9;
      heart.scale = u <= 0 ? 0.3 : Math.min(1, 0.3 + u * 4);
      heart.show = u <= 0 || u >= 1 ? 0 : Math.min(1, u * 8, (1 - u) * 3.5);
    },
  },
  // The loading dots: one after another
  dots: {
    time: 1.7,
    x: [18, 48, 78],
    hops: [[hop(0.2, 0.62, 0, 0, 35)], [hop(0.38, 0.82, 0, 0, 30)], [hop(0.62, 1.06, 0, 0, 20)]],
  },
};

/** Plays a scene on loose springs, four times over so the end meets the start, and keeps the last */
function play(scene) {
  const frames = Math.round(scene.time / STEP);
  const all = WHO.map((who, i) => ({ i, ...who, x: 0, y: 0, squash: 0, squashV: 0, lean: 0, leanV: 0, lookX: 0, lookY: 0 }));
  const thing = { x: 48, y: 40, turn: 0, scale: 1, show: 1 };
  const bodies = all.map(() => []), eyes = all.map(() => []), things = [];
  const tall = (o) => SIZE * (1 + o.squash) * o.size;
  const face = (i) => [scene.x[i] + all[i].x, all[i].y + 13];
  const top = (i) => ({ x: scene.x[i] + all[i].x + tall(all[i]) * Math.tan(-all[i].lean), y: all[i].y + tall(all[i]) });
  for (let n = 0; n < frames * 4; n++) {
    const t = (n % frames) * STEP;
    const at = (k) => Math.abs(mod(t - k + scene.time / 2, scene.time) - scene.time / 2) < STEP / 2;
    for (const o of all) {
      const hops = scene.hops[o.i];
      const now = hops.find((p) => t >= p.a && t < p.b);
      let rest = 0, across = 0;
      if (now) {
        const u = (t - now.a) / (now.b - now.a);
        o.x = mix(now.x0, now.x1, u) + (now.dx ?? 0) * (1 - Math.abs(2 * u - 1));
        o.y = 4 * now.h * u * (1 - u);
        across = (now.x1 - now.x0) / (now.b - now.a);
        rest = Math.min(0.03, Math.abs((4 * now.h * (1 - 2 * u)) / (now.b - now.a)) / 7000);
      } else if (hops.length) {
        o.x = (hops.findLast((p) => t >= p.b) ?? hops.at(-1)).x1;
        o.y = 0;
      }
      for (const p of hops) {
        const soon = mod(p.a - t, scene.time);
        if (!now && !p.startled && soon > 0 && soon < 0.17) rest = -0.035 * Math.min(1, p.h / 14);
        if (at(p.b)) {
          const hard = Math.min(1, 0.35 + p.h / 40);
          o.squashV -= 1.5 * hard * o.weight;
          o.leanV += (p.x1 - p.x0) * 0.025;
          for (const other of all) if (other !== o) other.squashV -= 0.7 * hard;
        }
      }
      const tilt = scene.nudge?.(o, t, at) || 0;
      // Barely squashed at all: they have to stay round
      o.squashV += (-400 * (o.squash - rest) - 10.8 * o.squashV) * STEP;
      o.squash = clamp(o.squash + o.squashV * STEP, -0.06, 0.04);
      o.leanV += (-289 * (o.lean - clamp(across / 1100, -0.14, 0.14) - tilt) - 10.88 * o.leanV) * STEP;
      o.lean = clamp(o.lean + o.leanV * STEP, -0.2, 0.2);
    }
    if (scene.look)
      for (const o of all) {
        const what = scene.look(o, t, face, [thing.x, thing.y]);
        const [x, y] = face(o.i), dx = what[0] - x, dy = y - what[1], far = Math.max(9, Math.hypot(dx, dy));
        o.lookX += (dx / far - o.lookX) * STEP * 13;
        o.lookY += (dy / far - o.lookY) * STEP * 13;
      }
    scene.thing?.(thing, t, top);
    if (n < frames * 3 || n % 4) continue;
    things.push([((thing.x - 48) / SIZE) * 100, (-(thing.y - 11) / SIZE) * 100, thing.turn, thing.scale * 100, thing.show * 100]);
    all.forEach((o, i) => {
      bodies[i].push([(o.x / SIZE) * 100, (-o.y / SIZE) * 100, -o.lean * 57.3, (1 + o.squash) ** -0.68 * o.size * 100, (1 + o.squash) * o.size * 100]);
      eyes[i].push([o.lookX * 7.2 * o.gaze, o.lookY * 4.9 * o.gaze]);
    });
  }
  return { bodies, eyes, things };
}

/** Keeps only the stops that a straight line between two others can't stand in for */
function thin(track, slack) {
  const all = [...track, track[0]], keep = new Set([0, all.length - 1]);
  const split = (i, j) => {
    let worst = 1, where = 0;
    for (let m = i + 1; m < j; m++) {
      const u = (m - i) / (j - i);
      const off = Math.max(...all[m].map((v, c) => Math.abs(v - mix(all[i][c], all[j][c], u)) / slack[c]));
      if (off > worst) { worst = off; where = m; }
    }
    if (where) { keep.add(where); split(i, where); split(where, j); }
  };
  split(0, all.length - 1);
  return [...keep].sort((a, b) => a - b).map((k) => [+((k / (all.length - 1)) * 100).toFixed(1), all[k]]);
}

const one = (v) => +v.toFixed(1);
const part = (v) => +(v / 100).toFixed(2);
const frames = (name, track, slack, write) =>
  `@keyframes ${name} { ${thin(track, slack).map(([p, v]) => `${p}% { ${write(v)} }`).join(" ")} }\n`;

let css = "/* Written by scripts/opening-scenes.mjs. Change the scenes there, not here */\n";
for (const [name, scene] of Object.entries(SCENES)) {
  const { bodies, eyes, things } = play(scene);
  const body = (v) => `transform: translate(${one(v[0])}%, ${one(v[1])}%) rotate(${one(v[2])}deg) scale(${part(v[3])}, ${part(v[4])});`;
  bodies.forEach((track, i) => {
    const key = `${name}-${i}`;
    if (name === "dots") {
      css += `.dots circle:nth-child(${i + 1}) { animation: ${key} ${scene.time}s linear infinite; }\n`;
    } else {
      css += `.troupe-${name} .pal-${i} { left: ${+(((scene.x[i] - SIZE / 2) / 96) * 100).toFixed(2)}%; ${body(track[0])} animation: ${key} ${scene.time}s ${WAIT} linear infinite; }\n`;
      const eye = (v) => `transform: translate(${one(v[0])}%, ${one(v[1])}%);`;
      css += `.troupe-${name} .pal-${i} .pal-eyes { ${eye(eyes[i][0])} animation: ${key}-eyes ${scene.time}s ${WAIT} linear infinite; }\n`;
      css += frames(`${key}-eyes`, eyes[i], [1.3, 1.3], eye);
    }
    css += frames(key, track, [4, 4, 1.5, 1.2, 1.2], body);
  });
  if (scene.thing) {
    const fades = name === "winter";
    const write = (v) =>
      `transform: translate(${one(v[0])}%, ${one(v[1])}%) rotate(${Math.round(v[2])}deg)${fades ? ` scale(${part(v[3])}); opacity: ${part(v[4])}` : ""};`;
    css += `.troupe-${name} .troupe-thing { ${write(things[0])} animation: ${name}-thing ${scene.time}s ${WAIT} linear infinite; }\n`;
    css += frames(`${name}-thing`, things, [4, 4, 5, 8, 8], write);
  }
}
fs.writeFileSync(new URL("../src/styles/opening-scenes.css", import.meta.url), css);
