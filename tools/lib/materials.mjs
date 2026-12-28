/**
 * Surface materials. Each is a function of a point on the model that returns
 * `{ rgb, gloss, h, glow }`; `h` is relief in metres and becomes the normal map.
 *
 * A point has: `x y z` position, `s t` metres and `u v` 0-1 across its island,
 * `a` angle about the engine axis in turns, `e` edge wear and `ao` openness.
 */
import { fbm3, cells } from './noise.mjs';
import { stencil } from './stencil.mjs';

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const mix = (a, b, t) => (Array.isArray(a) ? a.map((x, k) => x + (b[k] - x) * t) : a + (b - a) * t);
const step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const line = (x, at, w) => 1 - step(w * 0.4, w, Math.abs(x - at));
const scale = (rgb, k) => rgb.map((c) => c * k);
const wave = (x) => Math.abs(Math.sin(x * Math.PI));

/** Bare metal: slow colour drift, tooling marks around the part, scuffs and bright edges. */
const metal = (base, { gloss = 0.5, tool = 0.12, grain = 0, blotch = 0.3, edge = 0.45, seed = 0 } = {}) => (p) => {
  const drift = fbm3(p.x * 9, p.y * 9, p.z * 9, 4, seed), lathe = fbm3(p.t * 700, p.s * 5, 0, 2, seed + 3) - 0.5;
  const scuff = step(0.66, 0.74, fbm3(p.x * 40, p.y * 14, p.z * 40, 3, seed + 5));
  const cast = grain ? fbm3(p.x * 260, p.y * 260, p.z * 260, 2, seed + 7) - 0.5 : 0;
  const worn = p.e * step(0.3, 0.55, fbm3(p.x * 55, p.y * 55, p.z * 55, 3, seed + 9) + 0.12);
  const k = 1 + (drift - 0.5) * blotch * 2 + lathe * tool * 2 + scuff * 0.1 + cast * grain * 2;
  return { rgb: mix(scale(base, k), base.map((c) => Math.min(235, c * 1.35 + 34)), worn * edge), gloss: clamp(gloss + (drift - 0.5) * 0.35 + worn * 0.2 - scuff * 0.08), h: lathe * 0.00006 + cast * 0.0004 * (grain * 4), glow: 0 };
};

/** Paint over metal: chips on edges, runs of grime, optional markings. */
const paint = (base, { gloss = 0.28, seed = 20, chips = 1, under = [104, 104, 106], marks } = {}) => (p) => {
  const drift = fbm3(p.x * 5, p.y * 5, p.z * 5, 4, seed), streak = fbm3(p.x * 34, p.y * 2.5, p.z * 34, 3, seed + 3);
  const n = fbm3(p.x * 70, p.y * 70, p.z * 70, 4, seed + 5);
  const chip = Math.max(step(0.64, 0.68, n + p.e * 0.14 * chips) * p.e, 0.8 * step(0.8, 0.82, n));
  let rgb = scale(base, 1 + (drift - 0.5) * 0.16 - 0.16 * step(0.55, 0.8, streak)), g = gloss + (drift - 0.5) * 0.15, h = 0;
  if (marks) { const m = marks(p, rgb); rgb = m.rgb; g += m.gloss ?? 0; h += m.h ?? 0; }
  return { rgb: mix(rgb, scale(under, 0.85 + 0.4 * n), chip), gloss: mix(g, 0.45, chip), h: h - chip * 0.0003, glow: 0 };
};

/** Colours that hot steel turns, from cool (0) to hottest (1). */
const temper = (rgb, heat, amount) => {
  const stops = [[0, rgb], [0.35, [160, 130, 84]], [0.6, [140, 86, 56]], [0.78, [96, 66, 92]], [0.92, [70, 78, 108]], [1, [86, 78, 76]]];
  const k = Math.max(1, stops.findIndex(([at]) => at >= heat)), [a, ca] = stops[k - 1], [b, cb] = stops[k];
  return mix(rgb, mix(ca, cb, clamp((heat - a) / (b - a))), amount);
};

/** Regeneratively cooled wall made of brazed tubes. `v` = 1 at the throat. */
const tubeWall = ({ tubes, base = [138, 127, 113], hot = 0.8, reach = 0.55 }) => (p) => {
  const x = p.a * tubes, tube = wave(x), id = fbm3(Math.floor(x) * 3.7, 0.5, 0.5, 1, 41);
  const mottled = fbm3(p.x * 7, p.y * 5, p.z * 7, 4, 43), streak = fbm3(p.x * 26, p.y * 1.6, p.z * 26, 3, 45);
  const heat = clamp((p.v - (1 - reach)) / reach + (mottled - 0.5) * 0.5);
  let rgb = temper(base, heat, hot * step(0.05, 0.3, heat));
  rgb = scale(rgb, (0.5 + 0.5 * tube ** 0.7) * (0.86 + 0.28 * id) * (0.82 + 0.36 * streak));
  // Soot washed up from the exit.
  rgb = mix(rgb, [38, 35, 33], 0.6 * step(0.86, 1.02, 1 - p.v + (streak - 0.5) * 0.22));
  return { rgb, gloss: 0.3 + 0.28 * tube * (0.6 + 0.8 * mottled), h: tube ** 0.6 * p.w / 260, glow: 0.1 * step(0.8, 1, p.v) * tube };
};

/** Smooth milled-channel wall with circumferential weld seams. */
const channelWall = ({ base = [130, 121, 110], welds = [], hot = 0.8, reach = 0.4 }) => (p) => {
  const turned = fbm3(p.t * 500, p.a * 30, 0, 2, 47) - 0.5, drift = fbm3(p.x * 3, p.y * 3, p.z * 3, 4, 49), streak = fbm3(p.x * 16, p.y * 0.9, p.z * 16, 3, 51);
  let heat = clamp((p.v - (1 - reach)) / reach + (drift - 0.5) * 0.3), bead = 0;
  for (const w of welds) { bead = Math.max(bead, line(p.v, w, 0.006)); heat = Math.max(heat, (0.3 + 0.4 * w) * (1 - step(0, 0.04, Math.abs(p.v - w) + (drift - 0.5) * 0.02))); }
  let rgb = scale(temper(base, heat, hot * step(0.04, 0.3, heat)), 0.9 + 0.3 * (drift - 0.5) + turned * 0.12 + 0.22 * (streak - 0.5));
  rgb = mix(rgb, [36, 34, 34], 0.65 * step(0.88, 1.03, 1 - p.v + (streak - 0.5) * 0.2));
  const ripple = bead * wave(p.a * 420);
  return { rgb: mix(rgb, [150, 146, 140], bead * 0.4), gloss: 0.5 + (drift - 0.5) * 0.4 + bead * 0.1, h: turned * 0.00008 + bead * 0.0012 + ripple * 0.0004, glow: 0.1 * step(0.8, 1, p.v) };
};

/** Carbon-composite nozzle extension: wound fibre under a matte sealant. */
const extension = (p) => {
  const wind = wave(p.a * 90 + p.t * 60) * 0.5 + wave(p.a * 90 - p.t * 60) * 0.5, band = fbm3(p.t * 60, p.a * 6, 0, 3, 53);
  const drift = fbm3(p.x * 5, p.y * 5, p.z * 5, 4, 55);
  const rgb = scale(mix([50, 48, 49], [62, 57, 55], step(0.4, 0.75, drift)), 0.75 + 0.3 * band + 0.22 * wind);
  return { rgb, gloss: 0.2 + 0.2 * wind * drift, h: wind * 0.0003 + band * 0.0002, glow: 0.5 * step(0.1, 1, p.v) };
};

/** Hot-gas side: soot and streaks, glowing towards the throat. */
const bore = ({ tubes = 0, from = 0, to = 1 } = {}) => (p) => {
  const tube = tubes ? wave(p.a * tubes) : 1, soot = fbm3(p.x * 20, p.y * 1.4, p.z * 20, 4, 57), patch = fbm3(p.x * 5, p.y * 4, p.z * 5, 4, 59);
  const rgb = scale(mix([92, 85, 79], [44, 39, 37], step(0.35, 0.68, patch)), (0.6 + 0.4 * tube) * (0.6 + 0.7 * soot));
  const depth = from + (to - from) * p.v;
  return { rgb, gloss: 0.18, h: tubes ? tube * p.w / 300 : 0, glow: (0.25 + 0.75 * step(0.05, 0.95, depth)) * (0.75 + 0.4 * soot) };
};

/** Injector face: concentric rings of elements. */
const injector = (p) => {
  const r = Math.hypot(p.x, p.z), ringAt = Math.round(r / 0.011), n = Math.max(1, ringAt * 6);
  const hole = 1 - step(0.0016, 0.003, Math.hypot(r - ringAt * 0.011, (((p.a * n) % 1) - 0.5) * (r * 2 * Math.PI) / n));
  return { rgb: mix([122, 92, 70], [16, 14, 14], hole), gloss: 0.35, h: -hole * 0.002, glow: 0.8 + 0.2 * hole };
};

/** Crinkled metallised blanket with taped seams. */
const foil = (base, seed = 61) => (p) => {
  const q = p.t * 7 + fbm3(p.x * 9, p.y * 9, p.z * 9, 2, seed) * 0.8, r = p.s * 7;
  const big = cells(r / 64, q / 64, 64, 64, seed), small = cells((r * 3.1) / 256, (q * 3.1) / 256, 256, 256, seed + 4);
  const facet = big.id * 0.6 + small.id * 0.4, ridge = clamp((big.f2 - big.f1) * 2) * 0.6 + clamp((small.f2 - small.f1) * 2) * 0.4;
  const tape = Math.max(line(p.u, 0.03, 0.02), line(p.v, 0.5, 0.012));
  return { rgb: mix(scale(base, 0.5 + 0.55 * facet + 0.2 * ridge), scale(base, 0.85), tape), gloss: mix(0.55 + 0.4 * facet, 0.45, tape), h: (ridge * 0.0016 + facet * 0.0012) * (1 - tape) + tape * 0.001, glow: 0 };
};

/** Filament-wound pressure vessel. */
const composite = (p) => {
  const lat = Math.floor((p.t * 200 + p.a * 14)) % 2, w1 = wave(p.s * 170 + p.t * 60), w2 = wave(p.s * 170 - p.t * 60);
  const drift = fbm3(p.x * 14, p.y * 14, p.z * 14, 3, 71);
  return { rgb: scale([44, 45, 49], 0.7 + 0.4 * (lat ? w1 : w2) + 0.4 * (drift - 0.5)), gloss: 0.5 + 0.25 * drift, h: (lat ? w1 : w2) * 0.0002, glow: 0 };
};

const braid = (base) => (p) => {
  const a = wave(p.u * 9 + p.t * 85), b = wave(p.u * 9 - p.t * 85), k = Math.max(a, b);
  return { rgb: scale(base, 0.45 + 0.65 * k), gloss: 0.4 * k, h: k * 0.0006, glow: 0 };
};

const harness = (p) => {
  const tie = line((p.t * 11) % 1, 0.5, 0.06), strand = wave(p.u * 5 + p.t * 9);
  return { rgb: mix(scale([34, 34, 37], 0.75 + 0.4 * strand), [150, 146, 136], tie), gloss: 0.25, h: strand * 0.0005 + tie * 0.0008, glow: 0 };
};

/** Rim of the thrust ring: panel joints, fasteners, an accent stripe and a stencilled name. */
const rim = (accent, label) => (p, rgb) => {
  const edge = Math.min(p.t, p.h - p.t), joint = Math.max(line(p.u, 0.002, 0.0022), line(p.u, 0.998, 0.0022));
  const along = ((p.s / 0.05) % 1 - 0.5) * 0.05, rivet = 1 - step(0.0025, 0.0038, Math.hypot(along, edge - 0.009));
  const stripe = step(0.3, 0.31, p.v) * (1 - step(0.69, 0.7, p.v));
  const size = p.h * 0.32, text = stripe ? stencil(label, (p.s - p.w * 0.14) / size, (p.v - 0.34) / 0.32) : 0;
  let out = mix(rgb, accent, stripe * (1 - step(0.36, 0.365, p.u) * (1 - step(0.375, 0.38, p.u))));
  out = mix(out, [226, 224, 216], text);
  return { rgb: scale(out, 1 - 0.6 * joint), h: rivet * 0.0008 - joint * 0.002 };
};

/**
 * Painted motor case. Every copy of a segment shares this, so markings repeat on both sides.
 * `band` is a black roll-pattern panel, `name` is lettered up the case and `stripes` are `[metres up, height, colour]`.
 */
const casing = ({ band, name, stripes = [], code } = {}) => (p, rgb) => {
  let out = rgb, h = 0;
  for (const [at, tall, colour] of stripes) out = mix(out, colour, step(-0.0015, 0.0015, p.t - at) * step(-0.0015, 0.0015, at + tall - p.t));
  if (band) out = mix(out, [40, 41, 44], step(-0.0015, 0.0015, p.t - band[0]) * step(-0.0015, 0.0015, band[1] - p.t) * step(-0.001, 0.001, p.u - 0.25) * step(-0.001, 0.001, 0.75 - p.u));
  if (name) {
    const size = 0.17, x = (p.t - 0.3) / size, y = (p.s - p.w * 0.5) / size + 0.5;
    out = mix(out, [36, 37, 40], stencil(name, x, 1 - y));
  }
  if (code) out = mix(out, [70, 70, 72], stencil(code, (p.s - p.w * 0.3) / 0.035, (p.t - 0.09) / 0.035));
  // Handling marks: a dashed line that shows if a segment has been stacked crooked.
  out = mix(out, [150, 60, 38], line(p.u, 0.06, 0.0016) * step(0.4, 0.45, wave(p.t * 9)));
  // Factory joints, faintly raised under the paint, and rain streaks below them.
  for (const v of [1 / 3, 2 / 3]) h += line(p.v, v, 0.01) * 0.0025;
  const run = fbm3(p.x * 30, p.y * 0.8, p.z * 30, 3, 81), grime = step(0.52, 0.8, run) * 0.32 + 0.2 * step(0.9, 1, p.v) + 0.22 * step(0.93, 1, 1 - p.v);
  return { rgb: mix(out, [104, 96, 84], grime), h };
};

/** Quilted glass-cloth curtain that keeps hot gas out of the skirt. */
const curtain = (p) => {
  const pleat = wave(p.a * 36), weave = wave(p.s * 160) * wave(p.t * 160), soot = fbm3(p.x * 8, p.y * 8, p.z * 8, 4, 83);
  return { rgb: scale(mix([150, 142, 126], [74, 66, 58], step(0.4, 0.75, soot)), 0.6 + 0.3 * pleat + 0.14 * weave), gloss: 0.12, h: pleat * 0.004 + weave * 0.0004, glow: 0 };
};

/** Sprayed cork insulation: rough and tan, cooked darker towards the bottom edge. */
const cork = (p) => {
  const grain = fbm3(p.x * 120, p.y * 120, p.z * 120, 3, 85), drift = fbm3(p.x * 6, p.y * 6, p.z * 6, 4, 87);
  return { rgb: mix(scale([158, 112, 66], 0.62 + 0.5 * grain + 0.3 * drift), [48, 40, 36], 0.75 * step(0.55, 1.05, 1 - p.v + (drift - 0.5) * 0.5)), gloss: 0.1, h: grain * 0.0012, glow: 0 };
};

/** Ablative nozzle: wrapped carbon phenolic in rings, scorched near the lip. */
const ablative = (p) => {
  const ply = fbm3(p.t * 220, p.a * 9, 0, 3, 89), ring = line((p.v * 5) % 1, 0.5, 0.05), drift = fbm3(p.x * 9, p.y * 4, p.z * 9, 4, 91);
  const rgb = mix(scale([92, 78, 66], 0.7 + 0.5 * ply + 0.3 * (drift - 0.5)), [36, 32, 31], 0.8 * step(0.55, 1, 1 - p.v + (drift - 0.5) * 0.4));
  return { rgb: scale(rgb, 1 - 0.45 * ring), gloss: 0.18, h: ply * 0.0005 - ring * 0.0014, glow: 0.12 * step(0.6, 1, p.v) };
};

/** Mystery Goo behind glass: slow swirls, bright veins and bubbles that have stopped on their way up. */
const goo = (p) => {
  const warp = fbm3(p.x * 4, p.y * 4, p.z * 4, 3, 101) * 2.4, swirl = fbm3(p.x * 6 + warp, p.y * 5 - warp, p.z * 6 + warp, 5, 103);
  const vein = 1 - step(0, 0.09, Math.abs(swirl - 0.5)), c = cells((p.x * 14 + p.z * 11 + 128) / 256, (p.y * 14 + 128) / 256, 256, 256, 105);
  const size = c.f1, rim = c.id > 0.55 ? line(size, 0.24, 0.07) : 0, inside = c.id > 0.55 ? 1 - step(0.2, 0.26, size) : 0;
  const light = clamp(0.34 + 0.5 * step(0.3, 0.75, swirl) + 0.3 * vein + 0.35 * rim - 0.16 * inside);
  return { rgb: mix([18, 58, 30], [104, 176, 74], light), gloss: 0.92, h: 0, glow: 0.18 + 0.82 * light * light };
};

/** Equipment box: screws at the corners, a data plate and a warning tab. */
const boxLid = (label) => (p, rgb) => {
  const read = p.v, rise = 1 - p.u; // Boxes stand with their long side along v.
  const ds = Math.min(p.s, p.w - p.s), dt = Math.min(p.t, p.h - p.t);
  const screw = 1 - step(0.0028, 0.004, Math.hypot(ds - 0.011, dt - 0.011)), groove = Math.min(ds, dt) > 0.018 ? 0 : line(Math.min(ds, dt), 0.0175, 0.0014);
  // Long labels get a plate the width of the lid.
  const half = label.length > 9 ? 0.4 : 0.28, tall = label.length > 9 ? 0.2 : 0.12;
  const plate = Math.abs(read - 0.5) < half + 0.04 && Math.abs(rise - 0.32) < tall ? 1 : 0, text = plate ? stencil(label, (read - 0.5 + half) / (half * 2) * (label.length * 0.95), (p.u - 0.68 + tall / 2) / tall) : 0;
  return { rgb: mix(mix(scale(rgb, 1 - 0.5 * groove), [150, 150, 146], Math.max(screw, plate)), [28, 28, 30], text), gloss: 0.2 * Math.max(screw, plate), h: screw * 0.0008 - groove * 0.001 + plate * 0.0003 };
};

const WHITE = [190, 189, 183];
export const M = {
  steel: metal([138, 139, 142], { gloss: 0.62, seed: 1 }),
  polished: metal([176, 178, 182], { gloss: 0.85, blotch: 0.12, tool: 0.05, seed: 2 }),
  dark: metal([66, 67, 71], { gloss: 0.46, seed: 3 }),
  cast: metal([104, 102, 100], { gloss: 0.36, grain: 0.16, tool: 0, edge: 0.6, seed: 4 }),
  inconel: metal([112, 101, 91], { gloss: 0.44, grain: 0.08, blotch: 0.5, seed: 5 }),
  burnt: metal([84, 72, 66], { gloss: 0.34, grain: 0.08, blotch: 0.8, seed: 6 }),
  titanium: metal([124, 120, 116], { gloss: 0.5, seed: 7 }),
  bronze: metal([142, 106, 70], { gloss: 0.55, blotch: 0.45, seed: 8 }),
  copper: metal([156, 100, 72], { gloss: 0.6, blotch: 0.5, seed: 9 }),
  fastener: metal([92, 92, 95], { gloss: 0.6, blotch: 0.5, tool: 0, seed: 10 }),
  white: paint(WHITE),
  grey: paint([138, 141, 145], { seed: 25 }),
  charcoal: paint([52, 54, 58], { seed: 27, under: [128, 128, 130] }),
  carbonTube: composite,
  gold: foil([206, 150, 62]),
  silver: foil([164, 166, 170], 66),
  braid: braid([128, 128, 130]),
  harness,
  injector,
  extension,
  curtain,
  cork,
  ablative,
  goo,
};
export const make = {
  tubeWall, channelWall, bore,
  rim: (accent, label) => paint(WHITE, { marks: rim(accent, label) }),
  casing: (options) => paint(WHITE, { chips: 0.35, marks: casing(options) }),
  accent: (rgb) => paint(rgb, { seed: 29 }),
  equipment: (rgb, label) => paint(rgb, { seed: 31, marks: boxLid(label) }),
};
