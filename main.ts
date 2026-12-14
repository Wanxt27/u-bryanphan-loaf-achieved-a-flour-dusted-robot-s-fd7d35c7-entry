// Loaf Achieved — a flour-dusted robot's first sourdough.
// One deterministic 1024x1024 picture, drawn programmatically with
// signed-distance-field shapes and a hand-written PNG encoder.
// Pure Node builtins only: no network, no randomness, no clock, no assets.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;

type RGB = [number, number, number];

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const mix = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

// ---- signed distance helpers (screen coords: x right, y down) ----
const sdCircle = (x: number, y: number, cx: number, cy: number, r: number): number =>
  Math.hypot(x - cx, y - cy) - r;

const sdEllipse = (
  x: number, y: number, cx: number, cy: number, rx: number, ry: number,
): number => {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  return (Math.hypot(dx, dy) - 1) * Math.min(rx, ry);
};

const sdRoundBox = (
  x: number, y: number, cx: number, cy: number, hx: number, hy: number, r: number,
): number => {
  const qx = Math.abs(x - cx) - (hx - r);
  const qy = Math.abs(y - cy) - (hy - r);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
};

const sdCapsule = (
  x: number, y: number,
  ax: number, ay: number, bx: number, by: number, r: number,
): number => {
  const pax = x - ax;
  const pay = y - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const t = clamp01((pax * bax + pay * bay) / (bax * bax + bay * bay));
  return Math.hypot(pax - bax * t, pay - bay * t) - r;
};

// Thick arc of a circle; angles in radians, screen convention (y down).
const sdArc = (
  x: number, y: number, cx: number, cy: number, r: number,
  a0: number, a1: number, thick: number,
): number => {
  const dx = x - cx;
  const dy = y - cy;
  let a = Math.atan2(dy, dx);
  // normalise into [a0, a0 + 2pi) so the clamp below is well defined
  while (a < a0) a += Math.PI * 2;
  while (a >= a0 + Math.PI * 2) a -= Math.PI * 2;
  const ca = Math.min(Math.max(a, a0), a1);
  const px = cx + r * Math.cos(ca);
  const py = cy + r * Math.sin(ca);
  return Math.hypot(x - px, y - py) - thick;
};

// Convex polygon SDF (points given clockwise in screen coords).
const sdPoly = (x: number, y: number, pts: Array<[number, number]>): number => {
  let d = Infinity;
  let inside = true;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % pts.length];
    const ex = bx - ax;
    const ey = by - ay;
    const t = clamp01(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey));
    const dist = Math.hypot(x - (ax + ex * t), y - (ay + ey * t));
    if (dist < d) d = dist;
    // cross product: for this winding, interior is cross >= 0
    if (ex * (y - ay) - ey * (x - ax) < 0) inside = false;
  }
  return inside ? -d : d;
};

const union = (...ds: number[]): number => Math.min(...ds);

// ---- palette ----
const INK: RGB = [58, 38, 32];          // warm dark outline
const CREAM: RGB = [255, 243, 222];
const FLOUR: RGB = [255, 252, 246];
const MINT: RGB = [122, 199, 186];
const MINT_DARK: RGB = [74, 154, 143];
const SCREEN: RGB = [24, 58, 56];
const AMBER: RGB = [255, 196, 64];
const ORANGE: RGB = [242, 130, 66];
const CRUST: RGB = [201, 122, 52];
const CRUST_LIGHT: RGB = [232, 164, 92];
const CRUST_DARK: RGB = [150, 82, 36];
const WOOD: RGB = [166, 106, 62];
const WOOD_DARK: RGB = [122, 74, 42];
const PINK: RGB = [248, 150, 138];

// deterministic flour motes floating in the air: [x, y, r, alpha]
const MOTES: Array<[number, number, number, number]> = [
  [150, 250, 7, 0.5], [205, 410, 5, 0.45], [120, 560, 6, 0.4],
  [255, 180, 5, 0.5], [790, 210, 6, 0.5], [870, 380, 7, 0.45],
  [905, 570, 5, 0.4], [735, 130, 5, 0.45], [330, 105, 6, 0.4],
  [660, 90, 5, 0.4], [95, 700, 5, 0.35], [930, 720, 6, 0.35],
  [180, 790, 5, 0.3], [845, 800, 5, 0.3], [420, 70, 4, 0.35],
  [590, 60, 4, 0.35],
];

function renderPixel(x: number, y: number): RGB {
  // warm kitchen wall, gently glowing behind the robot
  let col = mix([250, 222, 178], [238, 178, 124], clamp01(y / H));
  const glow = clamp01(1 - Math.hypot(x - 512, y - 430) / 620);
  col = mix(col, [255, 238, 205], glow * glow * 0.55);

  const paint = (d: number, c: RGB, alpha = 1): void => {
    const t = clamp01((1.6 - d) / 3.2);
    const s = t * t * (3 - 2 * t);
    if (s > 0) col = mix(col, c, s * alpha);
  };

  // ---- background: arched window glow, side shelves, floor ----
  paint(sdRoundBox(x, y, 512, 360, 360, 330, 170), [252, 231, 196], 0.55);
  paint(sdRoundBox(x, y, 512, 360, 330, 300, 150), [255, 240, 210], 0.5);
  // shelves with jars (kept at the edges, uncluttered)
  for (const sx of x < 240 ? [128] : x > 784 ? [896] : []) {
    paint(sdRoundBox(x, y, sx, 352, 86, 10, 8), WOOD_DARK, 0.9);
    paint(sdRoundBox(x, y, sx - 42, 308, 24, 36, 10), [214, 120, 84], 0.95);
    paint(sdRoundBox(x, y, sx - 42, 276, 26, 9, 6), WOOD_DARK, 0.95);
    paint(sdRoundBox(x, y, sx + 34, 316, 20, 28, 9), [146, 176, 140], 0.95);
    paint(sdRoundBox(x, y, sx + 34, 290, 22, 8, 6), WOOD_DARK, 0.95);
  }
  // floor
  paint(902 - y, [196, 116, 78]);
  paint(sdCapsule(x, y, 0, 902, W, 902, 3), [160, 88, 58]);
  for (let i = y > 880 ? 0 : 5; i < 5; i++) {
    paint(sdCapsule(x, y, 60 + i * 230, 1010, 190 + i * 230, 918, 3), [178, 100, 66], 0.6);
  }
  // soft shadow under the robot
  paint(sdEllipse(x, y, 512, 930, 300, 40), [140, 76, 50], 0.45);

  // ---- tipped flour sack, bottom left, with its spill ----
  if (x < 380 && y > 720) {
  paint(sdEllipse(x, y, 215, 922, 130, 26), FLOUR, 0.9);            // spill
  paint(sdEllipse(x, y, 300, 930, 60, 16), FLOUR, 0.8);
  paint(sdPoly(x, y, [[86, 918], [112, 798], [210, 820], [232, 918]]), INK);
  paint(sdPoly(x, y, [[95, 912], [119, 807], [204, 827], [224, 912]]), [222, 192, 150]);
  paint(sdEllipse(x, y, 164, 812, 52, 18), [150, 116, 82]);         // open mouth
  paint(sdEllipse(x, y, 172, 806, 46, 17), FLOUR);                  // flour heaped at mouth
  paint(sdCapsule(x, y, 120, 842, 208, 862, 4), [196, 160, 116]);   // fold crease
  paint(sdEllipse(x, y, 158, 862, 34, 26), [240, 216, 178]);        // sack label patch
  paint(sdCapsule(x, y, 158, 884, 158, 842, 4), CRUST_DARK);        // wheat stamp
  paint(sdCapsule(x, y, 158, 856, 142, 842, 4), CRUST_DARK);
  paint(sdCapsule(x, y, 158, 856, 174, 842, 4), CRUST_DARK);
  paint(sdCapsule(x, y, 158, 870, 144, 858, 4), CRUST_DARK);
  paint(sdCapsule(x, y, 158, 870, 172, 858, 4), CRUST_DARK);
  }

  // ---- robot feet and legs ----
  if (y > 780) {
  for (const fx of [428, 596]) {
    paint(sdCapsule(x, y, fx, 830, fx, 892, 30), INK);
    paint(sdCapsule(x, y, fx, 830, fx, 892, 23), MINT_DARK);
    paint(sdRoundBox(x, y, fx, 916, 66, 27, 22), INK);
    paint(sdRoundBox(x, y, fx, 914, 59, 21, 18), ORANGE);
    paint(sdEllipse(x, y, fx - 20, 902, 28, 9), FLOUR, 0.85);       // flour on the shoe
  }

  }
  // ---- body ----
  if (y > 500) {
  paint(sdRoundBox(x, y, 512, 712, 196, 196, 84), INK);
  paint(sdRoundBox(x, y, 512, 712, 188, 188, 78), MINT);
  paint(sdEllipse(x, y, 418, 640, 60, 120), [150, 218, 205], 0.55); // side light
  paint(sdEllipse(x, y, 626, 790, 52, 110), MINT_DARK, 0.5);        // side shade

  // ---- apron (front closes over the belly, dusted white) ----
  paint(sdPoly(x, y, [[408, 600], [616, 600], [652, 884], [372, 884]]), INK);
  paint(sdPoly(x, y, [[416, 608], [608, 608], [643, 876], [381, 876]]), [198, 92, 72]);
  paint(sdCapsule(x, y, 440, 612, 470, 540, 13), [198, 92, 72]);   // straps
  paint(sdCapsule(x, y, 584, 612, 554, 540, 13), [198, 92, 72]);
  // pocket
  paint(sdRoundBox(x, y, 512, 806, 74, 48, 14), CREAM);
  paint(sdRoundBox(x, y, 512, 770, 74, 10, 8), [222, 198, 164]);
  // flour handprint + irregular dusting on the apron
  paint(sdEllipse(x, y, 450, 752, 33, 26), FLOUR, 0.95);
  paint(sdCircle(x, y, 420, 714, 12), FLOUR, 0.95);
  paint(sdCircle(x, y, 444, 702, 13), FLOUR, 0.95);
  paint(sdCircle(x, y, 470, 706, 12), FLOUR, 0.95);
  paint(sdCircle(x, y, 490, 720, 10), FLOUR, 0.9);
  paint(sdEllipse(x, y, 592, 752, 34, 23), FLOUR, 0.85);
  paint(sdCircle(x, y, 562, 732, 15), FLOUR, 0.82);
  paint(sdCircle(x, y, 622, 772, 14), FLOUR, 0.82);
  paint(sdEllipse(x, y, 500, 864, 58, 18), FLOUR, 0.8);
  paint(sdCircle(x, y, 626, 664, 15), FLOUR, 0.88);
  paint(sdCircle(x, y, 406, 798, 14), FLOUR, 0.85);
  paint(sdCircle(x, y, 540, 660, 9), FLOUR, 0.8);
  paint(sdCircle(x, y, 428, 842, 10), FLOUR, 0.8);

  }
  // ---- arms hoisting the board (shoulders out, forearms up) ----
  const arm = (sx: number, ex: number, ey: number, hx: number, hy: number): void => {
    if (sx < 512 ? x > 460 : x < 564) return;
    paint(sdCapsule(x, y, sx, 648, ex, ey, 40), INK);
    paint(sdCapsule(x, y, ex, ey, hx, hy, 40), INK);
    paint(sdCapsule(x, y, sx, 648, ex, ey, 32), MINT);
    paint(sdCapsule(x, y, ex, ey, hx, hy, 32), MINT);
    paint(sdCircle(x, y, ex, ey, 34), MINT_DARK);                   // elbow joint
    paint(sdCircle(x, y, ex, ey, 14), ORANGE);
    paint(sdCircle(x, y, hx, hy, 36), INK);                         // mitten hand
    paint(sdCircle(x, y, hx, hy, 29), MINT_DARK);
    paint(sdEllipse(x, y, hx - 8, hy - 14, 20, 12), FLOUR, 0.9);    // floury fingers
  };
  arm(372, 232, 788, 306, 668);
  arm(652, 792, 808, 718, 714);

  // ---- neck + head ----
  if (y < 545) {
  paint(sdRoundBox(x, y, 512, 478, 54, 40, 16), MINT_DARK);
  // antenna with a flour blob on top
  paint(sdCapsule(x, y, 512, 150, 512, 96, 10), INK);
  paint(sdCircle(x, y, 512, 88, 26), INK);
  paint(sdCircle(x, y, 512, 88, 20), ORANGE);
  paint(sdEllipse(x, y, 500, 72, 24, 13), FLOUR, 0.95);
  // ear caps
  for (const ex of [318, 706]) {
    paint(sdCircle(x, y, ex, 300, 44), INK);
    paint(sdCircle(x, y, ex, 300, 37), ORANGE);
    paint(sdCircle(x, y, ex, 300, 17), [255, 190, 120]);
    paint(sdEllipse(x, y, ex, 268, 26, 12), FLOUR, 0.85);
  }
  // head shell
  paint(sdRoundBox(x, y, 512, 298, 196, 168, 92), INK);
  paint(sdRoundBox(x, y, 512, 298, 188, 160, 86), [168, 224, 212]);
  paint(sdEllipse(x, y, 412, 212, 84, 52), [205, 242, 232], 0.7);   // shell light
  // flour dumped on the head: cap + drips down one side
  paint(sdEllipse(x, y, 452, 148, 118, 42), FLOUR, 0.97);
  paint(sdEllipse(x, y, 560, 140, 84, 34), FLOUR, 0.97);
  paint(sdCircle(x, y, 392, 132, 30), FLOUR, 0.97);
  paint(sdCircle(x, y, 478, 116, 34), FLOUR, 0.97);
  paint(sdCircle(x, y, 578, 124, 27), FLOUR, 0.97);
  paint(sdCircle(x, y, 640, 150, 22), FLOUR, 0.95);
  paint(sdCircle(x, y, 420, 176, 15), FLOUR, 0.9);
  paint(sdCircle(x, y, 604, 182, 13), FLOUR, 0.9);
  paint(sdCapsule(x, y, 356, 168, 350, 238, 21), FLOUR, 0.95);
  paint(sdCircle(x, y, 351, 256, 16), FLOUR, 0.95);
  paint(sdCapsule(x, y, 646, 160, 656, 218, 16), FLOUR, 0.9);

  // face screen
  paint(sdRoundBox(x, y, 512, 306, 142, 116, 62), INK);
  paint(sdRoundBox(x, y, 512, 306, 135, 109, 56), SCREEN);
  paint(sdEllipse(x, y, 440, 238, 62, 30), [70, 130, 124], 0.5);    // screen sheen
  // flour dusting across the face
  paint(sdEllipse(x, y, 398, 238, 36, 24), FLOUR, 0.92);
  paint(sdCircle(x, y, 428, 220, 15), FLOUR, 0.9);
  paint(sdEllipse(x, y, 628, 378, 34, 24), FLOUR, 0.88);
  paint(sdCircle(x, y, 600, 402, 14), FLOUR, 0.85);
  paint(sdCircle(x, y, 452, 406, 11), FLOUR, 0.8);
  paint(sdCircle(x, y, 640, 262, 12), FLOUR, 0.8);

  // THE one glowing eye, squinting with pride
  paint(sdEllipse(x, y, 512, 292, 76, 62), AMBER, 0.30);           // glow halo
  paint(sdEllipse(x, y, 512, 292, 58, 48), AMBER);                  // glowing eye
  paint(sdEllipse(x, y, 512, 262, 62, 34), SCREEN);                 // squinting lid
  paint(sdArc(x, y, 512, 300, 58, Math.PI * 1.12, Math.PI * 1.88, 7), [255, 226, 140]); // lid line
  paint(sdCircle(x, y, 528, 308, 17), [40, 30, 24]);                // pupil, down at loaf
  paint(sdCircle(x, y, 520, 300, 6), FLOUR);                        // sparkle
  // proud little smile + cheeks
  paint(sdArc(x, y, 512, 348, 40, Math.PI * 0.18, Math.PI * 0.82, 8), CREAM);
  paint(sdEllipse(x, y, 408, 352, 30, 17), PINK, 0.75);
  paint(sdEllipse(x, y, 616, 352, 30, 17), PINK, 0.75);

  }
  // ---- board + lopsided loaf, tilted so the loaf slides right ----
  const tilt = 0.10; // radians, right side down — the loaf is sliding
  const dx = x - 512;
  const dy = y - 648;
  const lx = Math.cos(tilt) * dx + Math.sin(tilt) * dy + 512;
  const ly = -Math.sin(tilt) * dx + Math.cos(tilt) * dy + 648;

  if (y > 370 && y < 800) {
  // steam puffs rising off the loaf
  paint(sdCircle(x, y, 322, 478, 14), FLOUR, 0.38);
  paint(sdCircle(x, y, 306, 444, 12), FLOUR, 0.38);
  paint(sdCircle(x, y, 318, 414, 9), FLOUR, 0.26);
  paint(sdCircle(x, y, 716, 462, 15), FLOUR, 0.36);
  paint(sdCircle(x, y, 734, 426, 12), FLOUR, 0.36);
  paint(sdCircle(x, y, 724, 394, 9), FLOUR, 0.24);

  // loaf shadow on the board
  paint(sdEllipse(lx, ly, 540, 636, 215, 26), [90, 52, 30], 0.4);

  // the loaf: a sagging union of blobs, bulk slumped to the right,
  // one flank drooping over the board's edge like it might slide off
  const loaf = (grow: number): number => {
    const body = union(
      sdEllipse(lx, ly, 474, 556, 156 + grow, 98 + grow),   // tall dome, left
      sdEllipse(lx, ly, 608, 592, 140 + grow, 76 + grow),   // slumped right bulk
      sdEllipse(lx, ly, 706, 620, 72 + grow, 54 + grow),    // drooping flank
      sdEllipse(lx, ly, 394, 600, 66 + grow, 52 + grow),    // left shoulder
    );
    return Math.max(body, ly - 648); // flat base sitting on the board
  };
  const loafInk = loaf(8);
  const loafBody = loaf(0);
  paint(loafInk, INK);
  paint(loafBody, CRUST);
  // baked shading: dark underside, golden top
  paint(Math.max(sdEllipse(lx, ly, 540, 642, 220, 58), loafBody), CRUST_DARK, 0.75);
  paint(Math.max(sdEllipse(lx, ly, 498, 506, 140, 56), loafBody), CRUST_LIGHT, 0.9);
  paint(Math.max(sdEllipse(lx, ly, 650, 558, 84, 42), loafBody), CRUST_LIGHT, 0.55);
  // scoring slashes, opening cream
  paint(sdCapsule(lx, ly, 418, 538, 472, 498, 11), [246, 214, 160]);
  paint(sdCapsule(lx, ly, 522, 524, 582, 488, 12), [246, 214, 160]);
  paint(sdCapsule(lx, ly, 622, 548, 672, 516, 10), [246, 214, 160]);
  paint(sdCapsule(lx, ly, 426, 532, 466, 504, 4), CRUST_DARK, 0.75);
  paint(sdCapsule(lx, ly, 530, 518, 576, 494, 4), CRUST_DARK, 0.75);
  paint(sdCapsule(lx, ly, 630, 542, 666, 522, 4), CRUST_DARK, 0.7);
  // flour dusted over the crust
  paint(sdEllipse(lx, ly, 462, 482, 44, 15), FLOUR, 0.55);
  paint(sdCircle(lx, ly, 516, 492, 16), FLOUR, 0.65);
  paint(sdEllipse(lx, ly, 606, 502, 38, 15), FLOUR, 0.65);
  paint(sdCircle(lx, ly, 696, 570, 17), FLOUR, 0.7);
  paint(sdCircle(lx, ly, 428, 566, 13), FLOUR, 0.6);

  // wooden board under the loaf
  paint(sdRoundBox(lx, ly, 500, 664, 268, 26, 22), INK);
  paint(sdRoundBox(lx, ly, 500, 662, 261, 20, 18), WOOD);
  paint(sdCapsule(lx, ly, 272, 656, 728, 656, 4), [196, 140, 92], 0.8); // grain
  paint(sdCapsule(lx, ly, 310, 672, 690, 672, 3), WOOD_DARK, 0.7);
  paint(sdEllipse(lx, ly, 330, 650, 52, 10), FLOUR, 0.8);          // flour on board
  paint(sdEllipse(lx, ly, 700, 652, 40, 9), FLOUR, 0.75);
  // the sagging flank spills OVER the board's front edge, mid-slide
  paint(sdCapsule(lx, ly, 742, 620, 756, 694, 38), INK);
  paint(sdCapsule(lx, ly, 742, 620, 756, 694, 31), CRUST);
  paint(sdEllipse(lx, ly, 757, 700, 30, 22), CRUST);
  paint(sdEllipse(lx, ly, 740, 650, 15, 28), CRUST_LIGHT, 0.8);
  paint(sdCapsule(lx, ly, 716, 640, 756, 652, 5), CRUST_DARK, 0.65); // fold crease
  // mitten hands gripping the board's front edge
  for (const [hx, hy] of [[306, 668], [718, 714]] as Array<[number, number]>) {
    paint(sdCircle(x, y, hx, hy, 37), INK);
    paint(sdCircle(x, y, hx, hy, 30), MINT_DARK);
    paint(sdEllipse(x, y, hx - 9, hy - 15, 20, 12), FLOUR, 0.9);
    paint(sdCapsule(x, y, hx - 16, hy + 6, hx + 14, hy + 2, 4), INK, 0.55);
  }

  }
  // pride sparkles flanking the loaf
  const sparkle = (cx: number, cy: number, s: number): void => {
    if (Math.abs(x - cx) > s + 4 || Math.abs(y - cy) > s + 4) return;
    const v = sdPoly(x, y, [[cx, cy - s], [cx + s * 0.26, cy], [cx, cy + s], [cx - s * 0.26, cy]]);
    const h = sdPoly(x, y, [[cx - s, cy], [cx, cy - s * 0.26], [cx + s, cy], [cx, cy + s * 0.26]]);
    paint(Math.min(v, h), [255, 214, 110], 0.95);
  };
  sparkle(196, 500, 34);
  sparkle(838, 520, 40);
  sparkle(792, 420, 24);
  sparkle(238, 392, 22);

  // flour motes drifting in the warm air
  for (const [mx, my, mr, ma] of MOTES) {
    if (Math.abs(x - mx) < mr + 3 && Math.abs(y - my) < mr + 3) {
      paint(sdCircle(x, y, mx, my, mr), FLOUR, ma);
    }
  }

  // gentle vignette
  const vig = clamp01((Math.hypot(x - 512, y - 512) - 560) / 420);
  col = mix(col, [120, 64, 40], vig * vig * 0.28);

  return col;
}

// ---- minimal PNG encoder (CRC32 + zlib deflate, filter 0 rows) ----
const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}
const crc32 = (buf: Buffer): number => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer): Buffer => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
};

function encodePng(): Buffer {
  const raw = Buffer.alloc(H * (1 + W * 3));
  let p = 0;
  for (let y = 0; y < H; y++) {
    raw[p++] = 0; // filter: none
    for (let x = 0; x < W; x++) {
      const [r, g, b] = renderPixel(x + 0.5, y + 0.5);
      raw[p++] = Math.round(clamp01(r / 255) * 255);
      raw[p++] = Math.round(clamp01(g / 255) * 255);
      raw[p++] = Math.round(clamp01(b / 255) * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const outDir = process.env.OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), encodePng());
console.log(`wrote ${join(outDir, "entry.png")} (${W}x${H})`);
