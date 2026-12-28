/** Reusable engine hardware. Pumps and flanges stand along Y unless given a direction. */
import { lathe, sweep, bends, spline, box, bolt, place, turn, radial, merge, sub, add, mul, norm, cross } from './mesh.mjs';

export const TAU = Math.PI * 2;
export const polar = (r, deg, y) => [r * Math.cos((deg * Math.PI) / 180), y, r * Math.sin((deg * Math.PI) / 180)];
export const move = (m, pos) => place(m, { pos });
export const dist = (a, b) => Math.hypot(...sub(a, b));
const lerp = (a, b, t) => a.map((x, k) => x + (b[k] - x) * t);

/** Thrust-optimised bell contour from throat to exit, as `[radius, y]` pairs. */
export function bell({ throat, exit, top, bottom, startAngle = 34, endAngle = 9, steps = 20 }) {
  const [a, b] = [startAngle, endAngle].map((d) => Math.tan((d * Math.PI) / 180));
  const len = top - bottom, N = [throat, 0], E = [exit, len];
  // Quadratic Bezier whose tangents match the wall angles at both ends.
  const qx = (E[0] - N[0] - b * len) / (a - b), Q = [N[0] + a * qx, qx];
  return Array.from({ length: steps + 1 }, (_, k) => {
    const t = k / steps, w = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
    return [w[0] * N[0] + w[1] * Q[0] + w[2] * E[0], top - (w[0] * N[1] + w[1] * Q[1] + w[2] * E[1])];
  });
}

/** Radius of a `[radius, y]` contour at a height. */
export const radiusOf = (contour) => (y) => {
  const k = Math.max(1, contour.findIndex((p) => p[1] <= y)), a = contour[k - 1], b = contour[k];
  return a[0] + Math.min(1, Math.max(0, (y - a[1]) / (b[1] - a[1]))) * (b[0] - a[0]);
};
/** The part of a contour between two heights. */
export function slice(contour, top, bottom) {
  const r = radiusOf(contour);
  return [[r(top), top], ...contour.filter((p) => p[1] < top - 1e-4 && p[1] > bottom + 1e-4), [r(bottom), bottom]];
}

export const disc = (r, h, mat, opt) => lathe([[0, h / 2], [r, h / 2], [r, -h / 2], [0, -h / 2]], mat, opt);
export const torus = (R, r, mat, { arc = 12, ...opt } = {}) => lathe(
  Array.from({ length: arc + 1 }, (_, k) => { const a = Math.PI / 2 - (k / arc) * TAU; return [R + r * Math.cos(a), r * Math.sin(a)]; }),
  mat, { rep: 4, crease: 60, bevel: 0, ...opt });
export const ball = (r, mat, opt) => lathe(Array.from({ length: 13 }, (_, k) => {
  const a = Math.PI / 2 - (k / 12) * Math.PI; return [Math.max(0, r * Math.cos(a)), r * Math.sin(a)];
}), mat, { crease: 60, bevel: 0, ...opt });
export const boltRing = (R, y, count, r, { mat = 'fastener', down = false, offset = 0 } = {}) =>
  radial(move(down ? place(bolt(r, mat), { dir: [0, -1, 0] }) : bolt(r, mat), [R, y, 0]), count, offset);

/** Bolted joint: two flanges, a gasket gap and a ring of bolts, centred on the origin. */
export function joint(r, mat = 'steel', { bolts = Math.max(6, Math.round(r * 80 + 4)), size, t } = {}) {
  const R = r * 1.32 + 0.008, h = t ?? Math.max(0.006, r * 0.16), b = size ?? Math.max(0.0035, r * 0.085);
  const half = lathe([[r * 0.9, h * 1.9], [r * 1.05, h * 1.9], [r * 1.12, h], [R, h], [R, h * 0.12], [r * 0.95, h * 0.12]], mat, { rep: 2, bevel: 0 });
  const top = merge(half, boltRing((R + r * 1.08) / 2, h, bolts, b));
  return merge(top, place(top, { dir: [0, -1, 0] }));
}

/** Bellows: a flexible, corrugated run between two points. */
export function bellows(a, b, r, mat = 'steel', waves = Math.max(4, Math.round(dist(a, b) / (r * 0.24)))) {
  const len = dist(a, b), pts = [];
  for (let k = 0; k <= waves * 3; k++) pts.push([r * (1.07 + 0.12 * Math.sin((k / 3) * TAU)), len / 2 - (k / (waves * 3)) * len]);
  return place(lathe(pts, mat, { rep: 2, crease: 75, bevel: 0 }), { pos: lerp(a, b, 0.5), dir: sub(a, b) });
}

/**
 * Rigid pipe with real bends. `ends` adds a bolted joint at the start and/or finish,
 * `welds` adds weld collars beside each bend.
 */
export function pipe(points, r, mat = 'steel', { bend = 2.6, ends = [0, 0], joints = 'steel', welds = true, taper, density = 1, sides } = {}) {
  const path = bends(points, r * bend), parts = [sweep(path, taper ? (t) => r * taper(t) : r, mat, { density, sides })];
  ends.forEach((on, k) => {
    if (!on) return;
    const [p, q] = k ? [points.at(-1), points.at(-2)] : [points[0], points[1]], rr = r * (taper ? taper(k) : 1);
    parts.push(place(joint(rr, joints), { pos: add(p, mul(norm(sub(q, p)), rr * 0.2 + 0.006)), dir: sub(q, p) }));
  });
  if (welds && r > 0.012 && !taper) for (let k = 1; k + 1 < points.length; k++) {
    const a = norm(sub(points[k - 1], points[k])), b = norm(sub(points[k + 1], points[k]));
    const turnAngle = Math.PI - Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
    if (turnAngle < 0.2) continue;
    const collar = lathe([[r, 0.0035], [r * 1.05 + 0.0008, 0], [r, -0.0035]], 'inconel', { bevel: 0, crease: 70, rep: 2, seg: 14 });
    for (const [d, q] of [[a, points[k - 1]], [b, points[k + 1]]]) {
      const cut = Math.min(r * bend * Math.tan(turnAngle / 2), dist(q, points[k]) * 0.48);
      parts.push(place(collar, { pos: add(points[k], mul(d, cut)), dir: d }));
    }
  }
  return merge(parts);
}

/** Thin instrumentation line. */
export const line = (points, r = 0.005, mat = 'steel') => pipe(points, r, mat, { bend: 5, welds: false, density: 0.7, sides: 7 });
export const cable = (points, r = 0.007, mat = 'harness') => sweep(spline(points), r, mat, { sides: 7, density: 0.8 });

/**
 * Pump volute around a vertical shaft at `c`: a scroll that grows around the housing and
 * leaves on a tangent. `out` is the outlet heading in degrees; `spin` is 1 or -1.
 */
export function volute(c, R, r0, r1, out, spin, { mat = 'cast', reach = 0.05 } = {}) {
  const start = out - spin * 90 - spin * 330, n = 20, path = [], radii = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, r = r0 + (r1 - r0) * t;
    path.push(add(polar(R + r * 0.55, start + spin * 330 * t, 0), c)); radii.push(r);
  }
  const dir = polar(1, out, 0), end = add(path.at(-1), mul(dir, reach));
  path.push(end); radii.push(r1 * 1.02);
  const lengths = path.map((_, k) => k);
  const mesh = sweep(path, (t) => { const x = t * (lengths.length - 1), k = Math.min(Math.floor(x), lengths.length - 2); return radii[k] + (radii[k + 1] - radii[k]) * (x - k); }, mat, { sides: 13 });
  return { mesh, end, dir, r: r1 };
}

/** Strut with tapered ends and rod-end fittings. */
export function strut(a, b, r, mat, { fitting = 'titanium' } = {}) {
  const len = dist(a, b), cone = Math.min(len * 0.14, r * 4.5);
  const end = merge(lathe([[r * 0.5, cone], [r * 0.5, cone * 0.62], [r * 0.95, cone * 0.6], [r * 0.95, cone * 0.42], [r * 1.12, cone * 0.02], [r * 1.12, -cone * 0.12], [r, -cone * 0.14]], fitting, { bevel: 0.0015 }), move(ball(r * 0.95, fitting), [0, cone * 1.02, 0]));
  return merge(
    sweep([lerp(a, b, cone / len), lerp(b, a, cone / len)], r, mat, { caps: false }),
    place(end, { pos: lerp(a, b, cone / len), dir: sub(a, b) }), place(end, { pos: lerp(b, a, cone / len), dir: sub(b, a) }),
  );
}

/** Tapered web standing on a cone from `[r, y]` a to b at angle 0, `depth` tall. */
export function rib(a, b, depth, thick, mat) {
  const d = sub([b[0], b[1], 0], [a[0], a[1], 0]), len = Math.hypot(...d);
  return place(box([depth, len, thick], mat, { bevel: 0.003 }), { pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0], dir: d });
}

/** Valve body in a line, with a side-mounted actuator pointing along `side`. */
export function valve(pos, dir, r, side, { body = 'cast', motor = 'charcoal' } = {}) {
  const s = norm(side);
  return merge(
    place(lathe([[r, r * 1.7], [r * 1.35, r * 1.5], [r * 1.35, r * 1.2], [r * 1.12, r * 1.1], [r * 1.3, r * 0.6], [r * 1.36, 0], [r * 1.3, -r * 0.6], [r * 1.12, -r * 1.1], [r * 1.35, -r * 1.2], [r * 1.35, -r * 1.5], [r, -r * 1.7]], body, { bevel: 0.002 }), { pos, dir }),
    place(lathe([[0, r * 4], [r * 0.5, r * 4], [r * 0.55, r * 3.9], [r * 0.72, r * 3.85], [r * 0.72, r * 2.4], [r * 0.9, r * 2.35], [r * 0.9, r * 2.05], [r * 0.5, r * 2], [r * 0.5, r * 1]], motor, { bevel: 0.002 }), { pos, dir: s }),
    place(boltRing(r * 0.8, r * 2.36, 6, Math.max(0.0025, r * 0.08)), { pos, dir: s }),
    place(disc(r * 0.2, r * 0.5, 'steel'), { pos: add(pos, mul(s, r * 4.2)), dir: s }),
  );
}

/** Electronics box with connectors along its lower edge. Faces outwards along +X. */
export function avionics([w, h, d], mat, { plugs = 3 } = {}) {
  const plug = place(merge(lathe([[0, 0.012], [0.0085, 0.012], [0.0085, 0.004], [0.011, 0.003], [0.011, -0.004], [0, -0.004]], 'dark', { bevel: 0.001 })), { dir: [0, -1, 0] });
  return merge(box([d, h, w], mat, { bevel: 0.005 }), box([d * 0.7, h * 1.06, w * 0.9], 'dark', { bevel: 0.002, density: 0.4 }),
    ...Array.from({ length: plugs }, (_, k) => move(plug, [0, -h / 2 - 0.006, w * ((k + 0.5) / plugs - 0.5) * 0.8])));
}

/** Small pressure bottle with a neck fitting. */
export const bottle = (r, h, mat) => lathe([[0, h / 2 + r * 0.5], [r * 0.22, h / 2 + r * 0.5], [r * 0.22, h / 2 + r * 0.2], [r * 0.3, h / 2 + r * 0.18],
  ...Array.from({ length: 6 }, (_, k) => { const a = 1.2 - (k / 5) * 1.2; return [r * Math.cos(a), h / 2 - r * 0.8 + r * Math.sin(a)]; }),
  ...Array.from({ length: 7 }, (_, k) => { const a = -(k / 6) * (Math.PI / 2); return [Math.max(0, r * Math.cos(a)), -h / 2 + r * 0.8 + r * Math.sin(a)]; })], mat, { crease: 45, bevel: 0.001 });

/** Clamp blocks that tie a line to the wall behind it. */
export const clamp = (p, dir, r) => place(merge(lathe([[r, r * 0.9], [r * 1.35, r * 0.9], [r * 1.35, -r * 0.9], [r, -r * 0.9]], 'dark', { bevel: 0.0015 })), { pos: p, dir });

/** Points that follow a contour down the bell at an angle, `gap` off the wall. */
export const hug = (contour, deg, ys, gap) => ys.map((y) => polar(radiusOf(contour)(y) + gap, deg, y));

export { lathe, sweep, bends, box, place, turn, radial, merge, sub, add, mul, norm, cross };
