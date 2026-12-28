/**
 * Small procedural mesh toolkit. Y is up; units are metres.
 * A mesh is `{ v, n, uv, i, e, k }`, wound for Unity (clockwise front faces).
 * `e` is edge wear per vertex. `k` is the vertex's island: a patch of texture with a
 * material and a real-world size. UVs are local to the island until `pack` runs.
 * Copies of a part share its islands, so they also share texture space.
 */
export const sub = (a, b) => a.map((x, k) => x - b[k]);
export const add = (a, b) => a.map((x, k) => x + b[k]);
export const mul = (a, s) => a.map((x) => x * s);
export const dot = (a, b) => a.reduce((s, x, k) => s + x * b[k], 0);
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const TAU = Math.PI * 2;

const empty = () => ({ v: [], n: [], uv: [], i: [], e: [], k: [] });
const at = (arr, k, w) => arr.slice(k * w, k * w + w);
const island = (mat, w, h, density = 1) => ({ mat, w: Math.max(w, 0.002), h: Math.max(h, 0.002), density });
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function vert(m, p, n, u, v, isl, e = 0) {
  m.v.push(p[0], p[1], p[2]); m.n.push(n[0], n[1], n[2]); m.uv.push(u, v); m.k.push(isl); m.e.push(e);
  return m.k.length - 1;
}

/** Add a triangle, flipping it if needed so that its face agrees with its vertex normals. */
function tri(m, a, b, c) {
  const { v, n } = m;
  const e = [0, 1, 2].map((j) => v[b * 3 + j] - v[a * 3 + j]), f = [0, 1, 2].map((j) => v[c * 3 + j] - v[a * 3 + j]);
  const face = cross(e, f);
  if (Math.hypot(...face) < 1e-12) return;
  const s = [0, 1, 2].reduce((t, j) => t + face[j] * (n[a * 3 + j] + n[b * 3 + j] + n[c * 3 + j]), 0);
  if (s >= 0) m.i.push(a, b, c); else m.i.push(a, c, b);
}

/** Cut a small bevel into every sharp corner of a `[radius, y]` profile. Outer corners are marked as worn. */
function bevelled(profile, size) {
  const out = [];
  profile.forEach((p, k) => {
    const a = profile[k - 1], b = profile[k + 1];
    if (!a || !b) return out.push([...p, 0]);
    const d1 = [p[0] - a[0], p[1] - a[1]], d2 = [b[0] - p[0], b[1] - p[1]], l1 = Math.hypot(...d1), l2 = Math.hypot(...d2);
    const turn = Math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1]);
    if (Math.abs(turn) < 0.45) return out.push([...p, 0]);
    const c = Math.min(size, l1 * 0.35, l2 * 0.35), wear = turn < 0 ? 1 : 0;
    out.push([p[0] - (d1[0] / l1) * c, p[1] - (d1[1] / l1) * c, wear], [p[0] + (d2[0] / l2) * c, p[1] + (d2[1] / l2) * c, wear]);
  });
  return out;
}

/**
 * Revolve a `[radius, y]` profile about Y. Walk the profile down the outside
 * (and back up the inside) so that normals face out of the solid.
 * `rep` wedges share one island, mirrored in turn so that they join seamlessly.
 */
export function lathe(profile, mat, { seg, rep = 1, crease = 32, bevel = 0.004, density = 1, mirror = true } = {}) {
  const m = empty();
  const widest = Math.max(...profile.map((p) => p[0]));
  // Bevels on very small parts would cost triangles nobody can see.
  const pts = bevel && widest > 0.055 ? bevelled(profile, bevel) : profile.map((p) => [...p, 0]);
  seg ??= clamp(Math.round(8 + 62 * Math.sqrt(widest)), 10, 72);
  const dirs = [];
  let total = 0;
  for (let k = 0; k + 1 < pts.length; k++) {
    const dr = pts[k + 1][0] - pts[k][0], dy = pts[k + 1][1] - pts[k][1], l = Math.hypot(dr, dy);
    if (l < 1e-9) continue;
    dirs.push({ a: pts[k], b: pts[k + 1], d: [-dy / l, dr / l], s0: total, s1: total += l });
  }
  const per = Math.max(3, Math.round(seg / rep)), columns = per * rep;
  const isl = island(mat, (widest * TAU) / rep, total, density);
  const limit = Math.cos((crease * Math.PI) / 180);
  let run = [];
  const flush = () => {
    if (!run.length) return;
    const row = run.map((s, k) => {
      const p = run[k - 1];
      return { r: s.a[0], y: s.a[1], e: s.a[2], n: p ? norm([s.d[0] + p.d[0], s.d[1] + p.d[1]]) : s.d, v: s.s0 / total };
    });
    const z = run.at(-1);
    row.push({ r: z.b[0], y: z.b[1], e: z.b[2], n: z.d, v: z.s1 / total });
    for (let q = 0; q < rep; q++) {
      const base = m.k.length, w = per + 1;
      for (const p of row) for (let c = 0; c <= per; c++) {
        const ang = ((q * per + c) / columns) * TAU, cs = Math.cos(ang), sn = Math.sin(ang);
        vert(m, [p.r * cs, p.y, p.r * sn], [p.n[0] * cs, p.n[1], p.n[0] * sn], mirror && q % 2 ? 1 - c / per : c / per, 1 - p.v, isl, p.e);
      }
      for (let k = 0; k + 1 < row.length; k++) for (let c = 0; c < per; c++) {
        const a = base + k * w + c;
        tri(m, a, a + 1, a + w); tri(m, a + 1, a + w + 1, a + w);
      }
    }
    run = [];
  };
  for (const s of dirs) {
    if (run.length && run.at(-1).d[0] * s.d[0] + run.at(-1).d[1] * s.d[1] < limit) flush();
    run.push(s);
  }
  flush();
  return m;
}

/** Sweep a circle along a dense path. `radius` may be a function of the 0–1 position. */
export function sweep(path, radius, mat, { sides, caps = true, density = 1 } = {}) {
  const m = empty(), R = typeof radius === 'function' ? radius : () => radius;
  const widest = Math.max(...path.map((_, k) => R(k / (path.length - 1))));
  sides ??= clamp(Math.round(widest * 120 + 7), 6, 16);
  let side = null, length = 0;
  const lengths = path.map((p, k) => (length += k ? Math.hypot(...sub(p, path[k - 1])) : 0));
  const isl = island(mat, widest * TAU, length, density), w = sides + 1;
  const dirAt = (k) => norm(sub(path[Math.min(k + 1, path.length - 1)], path[Math.max(k - 1, 0)]));
  path.forEach((p, k) => {
    const dir = dirAt(k);
    if (!side) side = norm(cross(dir, Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    side = norm(sub(side, mul(dir, dot(side, dir))));
    const up = cross(dir, side), r = R(k / (path.length - 1));
    for (let c = 0; c <= sides; c++) {
      const a = (c / sides) * TAU, nn = add(mul(side, Math.cos(a)), mul(up, Math.sin(a)));
      vert(m, add(p, mul(nn, r)), nn, c / sides, lengths[k] / length, isl);
    }
    if (k) for (let c = 0; c < sides; c++) {
      const a = (k - 1) * w + c;
      tri(m, a, a + 1, a + w); tri(m, a + 1, a + w + 1, a + w);
    }
  });
  if (caps) for (const [k, sgn] of [[0, -1], [path.length - 1, 1]]) {
    const dir = mul(dirAt(k), sgn), v = lengths[k] / length;
    const hub = vert(m, path[k], dir, 0.5, v, isl), ringAt = m.k.length;
    for (let c = 0; c <= sides; c++) vert(m, at(m.v, k * w + c, 3), dir, c / sides, v, isl);
    for (let c = 0; c < sides; c++) tri(m, hub, ringAt + c, ringAt + c + 1);
  }
  return m;
}

/** Straight runs joined by circular bends, the way real plumbing is made. */
export function bends(points, radius) {
  const out = [points[0]];
  for (let k = 1; k + 1 < points.length; k++) {
    const p = points[k], a = sub(points[k - 1], p), b = sub(points[k + 1], p), la = Math.hypot(...a), lb = Math.hypot(...b);
    const da = norm(a), db = norm(b), turn = Math.PI - Math.acos(clamp(dot(da, db), -1, 1));
    if (turn < 0.03) { out.push(p); continue; }
    const cut = Math.min(radius * Math.tan(turn / 2), la * 0.48, lb * 0.48), r = cut / Math.tan(turn / 2);
    const centre = add(p, mul(norm(add(da, db)), Math.hypot(r, cut)));
    const from = sub(add(p, mul(da, cut)), centre), to = sub(add(p, mul(db, cut)), centre);
    const count = Math.max(2, Math.ceil(turn / 0.3));
    for (let s = 0; s <= count; s++) {
      const t = s / count, wa = Math.sin((1 - t) * turn) / Math.sin(turn), wb = Math.sin(t * turn) / Math.sin(turn);
      out.push(turn > 3.1 ? add(centre, from) : add(centre, add(mul(from, wa), mul(to, wb))));
    }
  }
  out.push(points.at(-1));
  return out;
}

/** Smooth Catmull-Rom path, for cables and hoses. */
export function spline(points, steps = 7) {
  const path = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const [p0, p1, p2, p3] = [points[Math.max(k - 1, 0)], points[k], points[k + 1], points[Math.min(k + 2, points.length - 1)]];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      path.push([0, 1, 2].map((a) => 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * t
        + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t * t + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * t ** 3)));
    }
  }
  path.push(points.at(-1));
  return path;
}

/** Box with bevelled edges, centred on the origin. Opposite faces share an island. */
export function box(size, mat, { bevel = 0.004, density = 1 } = {}) {
  const m = empty(), b = Math.min(bevel, ...size.map((s) => s * 0.3)), half = size.map((s) => s / 2);
  const corner = {};
  for (let axis = 0; axis < 3; axis++) {
    const p = (axis + 1) % 3, q = (axis + 2) % 3, isl = { ...island(mat, size[p], size[q], density), rim: b };
    for (const s of [-1, 1]) {
      const n = [0, 0, 0]; n[axis] = s;
      const add4 = (inset, wear, nudge) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
        const pt = [0, 0, 0]; pt[axis] = s * half[axis]; pt[p] = i * (half[p] - inset); pt[q] = j * (half[q] - inset);
        const id = vert(m, pt, n, 0.5 + (pt[p] / size[p]), 0.5 + (pt[q] / size[q]), isl, wear);
        if (nudge) corner[[axis, s, i, j]] = id;
        return id;
      });
      const [a, c, d, e] = add4(b, 0, true);
      tri(m, a, c, d); tri(m, a, d, e);
    }
  }
  // Bevel strips and corner triangles reuse the face corners but need their own normals.
  const pick = (axis, signs) => corner[[axis, signs[axis], signs[(axis + 1) % 3], signs[(axis + 2) % 3]]];
  const copy = (id, n) => vert(m, at(m.v, id, 3), n, m.uv[id * 2], m.uv[id * 2 + 1], m.k[id], 1);
  for (let along = 0; along < 3; along++) for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
    const a1 = (along + 1) % 3, a2 = (along + 2) % 3, n = [0, 0, 0]; n[a1] = s1; n[a2] = s2;
    const sign = (s) => { const v = [0, 0, 0]; v[along] = s; v[a1] = s1; v[a2] = s2; return v; };
    const [A, B, C, D] = [pick(a1, sign(-1)), pick(a1, sign(1)), pick(a2, sign(1)), pick(a2, sign(-1))];
    // Each half of the strip stays inside one face's island.
    const nn = norm(n), mid = (P, Q, from) => {
      const id = copy(from, nn); for (let j = 0; j < 3; j++) m.v[id * 3 + j] = (m.v[P * 3 + j] + m.v[Q * 3 + j]) / 2; return id;
    };
    for (const [P, Q, R, S] of [[A, B, C, D], [D, C, B, A]]) {
      const x = [copy(P, nn), copy(Q, nn), mid(Q, R, Q), mid(P, S, P)];
      tri(m, x[0], x[1], x[2]); tri(m, x[0], x[2], x[3]);
    }
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    const nn = norm([x, y, z]), ids = [0, 1, 2].map((a) => pick(a, [x, y, z])), src = ids[0];
    const [a, c, d] = ids.map((id) => vert(m, at(m.v, id, 3), nn, m.uv[src * 2], m.uv[src * 2 + 1], m.k[src], 1));
    tri(m, a, c, d);
  }
  return m;
}

/** Hexagonal bolt head on a washer, standing on the XZ plane. */
export function bolt(r, mat, h = r * 1.1) {
  const m = empty(), isl = island(mat, r * 2.4, r * 2.4);
  const pt = (k, R, y) => [R * Math.cos((k * TAU) / 6), y, R * Math.sin((k * TAU) / 6)];
  const uv = (p) => [0.5 + p[0] / (r * 3.4), 0.5 + p[2] / (r * 3.4)];
  const quad = (pts, n, e) => { const id = pts.map((p) => vert(m, p, n, ...uv(p), isl, e)); tri(m, id[0], id[1], id[2]); if (id[3] !== undefined) tri(m, id[0], id[2], id[3]); };
  for (let k = 0; k < 6; k++) {
    const mid = ((k + 0.5) * TAU) / 6, out = [Math.cos(mid), 0, Math.sin(mid)];
    // Only the larger heads get a chamfer.
    const top = r > 0.0115 ? 0.82 : 1;
    quad([pt(k, r, 0), pt(k + 1, r, 0), pt(k + 1, r, h * top), pt(k, r, h * top)], out, 0.2);
    if (top < 1) quad([pt(k, r, h * top), pt(k + 1, r, h * top), pt(k + 1, r * top, h), pt(k, r * top, h)], norm([out[0], 1, out[2]]), 1);
    quad([pt(k, r * top, h), pt(k + 1, r * top, h), [0, h, 0]], [0, 1, 0], 0.4);
  }
  return m;
}

/** Move a mesh so its local +Y points along `dir`, then translate by `pos`. */
export function place(m, { pos = [0, 0, 0], dir = [0, 1, 0] } = {}) {
  const y = norm(dir);
  const x = norm(cross(y, Math.abs(y[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const z = cross(x, y), out = { ...m, v: [], n: [] };
  for (let k = 0; k < m.k.length * 3; k += 3) for (let j = 0; j < 3; j++) {
    out.v.push(m.v[k] * x[j] + m.v[k + 1] * y[j] + m.v[k + 2] * z[j] + pos[j]);
    out.n.push(m.n[k] * x[j] + m.n[k + 1] * y[j] + m.n[k + 2] * z[j]);
  }
  return out;
}

/** Rotate a mesh about Y by `deg` degrees (X towards Z). */
export function turn(m, deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const spin = (arr) => { const o = new Array(arr.length); for (let k = 0; k < arr.length; k += 3) { o[k] = arr[k] * c - arr[k + 2] * s; o[k + 1] = arr[k + 1]; o[k + 2] = arr[k] * s + arr[k + 2] * c; } return o; };
  return { ...m, v: spin(m.v), n: spin(m.n) };
}

/** `count` copies of a mesh rotated about Y. */
export const radial = (m, count, offset = 0) => merge(...Array.from({ length: count }, (_, k) => turn(m, offset + (k * 360) / count)));

export function merge(...meshes) {
  const out = empty();
  for (const m of meshes.flat()) {
    const base = out.k.length;
    for (const key of ['v', 'n', 'uv', 'e', 'k']) for (const x of m[key]) out[key].push(x);
    for (const x of m.i) out.i.push(x + base);
  }
  return out;
}

/** Compute per-vertex tangents from the UV layout. */
export function withTangents(m) {
  const count = m.v.length / 3;
  const s = Array.from({ length: count }, () => [0, 0, 0]), t = Array.from({ length: count }, () => [0, 0, 0]);
  for (let k = 0; k < m.i.length; k += 3) {
    const ids = m.i.slice(k, k + 3);
    const [a, b, c] = ids.map((j) => at(m.v, j, 3)), [ua, ub, uc] = ids.map((j) => at(m.uv, j, 2));
    const e1 = sub(b, a), e2 = sub(c, a), d1 = sub(ub, ua), d2 = sub(uc, ua);
    const det = d1[0] * d2[1] - d2[0] * d1[1];
    if (Math.abs(det) < 1e-14) continue;
    const sd = mul(sub(mul(e1, d2[1]), mul(e2, d1[1])), 1 / det), td = mul(sub(mul(e2, d1[0]), mul(e1, d2[0])), 1 / det);
    for (const j of ids) { s[j] = add(s[j], sd); t[j] = add(t[j], td); }
  }
  m.t = [];
  for (let j = 0; j < count; j++) {
    const n = at(m.n, j, 3);
    let tan = sub(s[j], mul(n, dot(n, s[j])));
    if (Math.hypot(...tan) < 1e-9) tan = cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    tan = norm(tan);
    m.t.push(...tan, dot(cross(n, tan), t[j]) < 0 ? -1 : 1);
  }
  return m;
}

/** Quaternion [x, y, z, w] turning +Z towards `dir` (Unity's LookRotation). */
export function lookRotation(dir) {
  const z = norm(dir), x = norm(cross(Math.abs(z[1]) < 0.99 ? [0, 1, 0] : [0, 0, 1], z)), y = cross(z, x);
  const [m00, m10, m20, m01, m11, m21, m02, m12, m22] = [...x, ...y, ...z];
  const q = [
    Math.sqrt(Math.max(0, 1 + m00 - m11 - m22)) / 2, Math.sqrt(Math.max(0, 1 - m00 + m11 - m22)) / 2,
    Math.sqrt(Math.max(0, 1 - m00 - m11 + m22)) / 2, Math.sqrt(Math.max(0, 1 + m00 + m11 + m22)) / 2,
  ];
  // Largest component is taken positive; the others get their signs relative to it.
  const big = q.indexOf(Math.max(...q));
  const s = (a, b) => (a + b < 0 ? -1 : 1);
  const signs = [
    [1, s(m01, m10), s(m02, m20), m21 - m12 < 0 ? -1 : 1],
    [s(m01, m10), 1, s(m12, m21), m02 - m20 < 0 ? -1 : 1],
    [s(m02, m20), s(m12, m21), 1, m10 - m01 < 0 ? -1 : 1],
    [m21 - m12 < 0 ? -1 : 1, m02 - m20 < 0 ? -1 : 1, m10 - m01 < 0 ? -1 : 1, 1],
  ][big];
  return q.map((v, k) => v * signs[k]);
}
