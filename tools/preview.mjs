/**
 * Draws an engine without starting KSP, with lighting close to the game's.
 * Usage: node tools/preview.mjs <engine> <out.png> [heading,pitch,zoom,lookY ...]
 */
import { writeFileSync } from 'node:fs';
import { ENGINES } from './lib/engines.mjs';
import { Bvh } from './lib/bvh.mjs';
import { encodePng } from './lib/png.mjs';
import { SIZE } from './lib/bake.mjs';

const [name, out, ...views] = process.argv.slice(2), W = 620, H = 820, AA = process.env.KX_DRAFT ? 1 : 2;
const began = Date.now(), { model, textures } = ENGINES[name]();
console.log(`${name}: ${textures.triangles} triangles, ${textures.islands} islands, built in ${((Date.now() - began) / 1000).toFixed(1)} s`);

// Flatten the hierarchy into world space.
const V = [], N = [], T = [], UV = [], I = [];
const qmul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
const spin = ([x, y, z, w], [a, b, c]) => { const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a); return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx]; };
(function walk(o, pos, rot) {
  const p = spin(rot, o.pos ?? [0, 0, 0]).map((x, k) => x + pos[k]), r = qmul(rot, o.rot ?? [0, 0, 0, 1]);
  if (o.mesh && o.name !== 'fairing') {
    const base = V.length / 3, m = o.mesh;
    for (let k = 0; k < m.v.length; k += 3) { V.push(...spin(r, m.v.slice(k, k + 3)).map((x, j) => x + p[j])); N.push(...spin(r, m.n.slice(k, k + 3))); }
    for (let k = 0; k < m.t.length; k += 4) T.push(...spin(r, m.t.slice(k, k + 3)), m.t[k + 3]);
    for (const x of m.uv) UV.push(x); for (const x of m.i) I.push(x + base);
  }
  for (const c of o.children ?? []) walk(c, p, r);
})(model.root, [0, 0, 0], [0, 0, 0, 1]);

const bvh = new Bvh(V, I), unit = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const texel = (data, u, v) => { const x = Math.min(SIZE - 1.001, Math.max(0, u * SIZE - 0.5)), y = Math.min(SIZE - 1.001, Math.max(0, v * SIZE - 0.5)), i = x | 0, j = y | 0, a = x - i, b = y - j, k = (j * SIZE + i) * 4; return [0, 1, 2, 3].map((c) => ((data[k + c] * (1 - a) + data[k + 4 + c] * a) * (1 - b) + (data[k + SIZE * 4 + c] * (1 - a) + data[k + SIZE * 4 + 4 + c] * a) * b) / 255); };
const heights = V.filter((_, k) => k % 3 === 1), top = heights.reduce((a, b) => Math.max(a, b)), depth = top - heights.reduce((a, b) => Math.min(a, b)), shots = views.length ? views : ['35,6,1,0.5'];
const img = new Float32Array(W * shots.length * H * 3);
shots.forEach((view, shot) => {
  const [head, pitch, zoom, look] = view.split(',').map(Number), h = head * Math.PI / 180, q = pitch * Math.PI / 180;
  const back = [Math.cos(h) * Math.cos(q), Math.sin(q), Math.sin(h) * Math.cos(q)], aim = [0, top - depth * look, 0], far = depth * 2.1 / zoom, eye = aim.map((x, k) => x + back[k] * far);
  const fwd = back.map((x) => -x), right = unit(cross([0, 1, 0], fwd)), up = cross(fwd, right), sun = unit(right.map((x, k) => -x * 0.55 + up[k] * 0.62 + back[k] * 0.75));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let s = 0; s < AA * AA; s++) {
    const sx = (x + (s % AA + 0.5) / AA - W / 2) / H * 0.62, sy = (H / 2 - y - (((s / AA) | 0) + 0.5) / AA) / H * 0.62, d = unit(fwd.map((f, k) => f + right[k] * sx + up[k] * sy));
    const hit = bvh.cast(...eye, ...d, 100), o = (y * W * shots.length + shot * W + x) * 3;
    let rgb = [0.52, 0.6, 0.7].map((c) => c * (0.75 + 0.35 * (1 - y / H)));
    if (hit) {
      const id = [0, 1, 2].map((j) => I[hit.tri * 3 + j]), w = [1 - hit.u - hit.v, hit.u, hit.v], mixv = (A, n) => Array.from({ length: n }, (_, j) => id.reduce((t, k, e) => t + A[k * n + j] * w[e], 0));
      const n0 = unit(mixv(N, 3)), t0 = mixv(T, 4), uv = mixv(UV, 2), tan = unit(t0.slice(0, 3)), bit = cross(n0, tan).map((c) => c * t0[3]);
      const col = texel(textures.diffuse, ...uv), nm = texel(textures.normal, ...uv), nx = nm[3] * 2 - 1, ny = nm[1] * 2 - 1, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const n = unit(n0.map((c, k) => c * nz + tan[k] * nx + bit[k] * ny)), p = eye.map((e, k) => e + d[k] * hit.d + n0[k] * 0.002);
      const lit = dot(n0, sun) > 0 && !bvh.cast(...p, ...sun, 10, true) ? 1 : 0, half = unit(sun.map((c, k) => c - d[k]));
      const diff = Math.max(0, dot(n, sun)) * lit, spec = Math.max(0, dot(n, half)) ** (0.4 * 128) * col[3] * lit * 0.75, sky = 0.34 + 0.1 * n[1];
      rgb = [0, 1, 2].map((c) => col[c] * (diff * 1.02 + sky * [0.95, 1, 1.12][c]) + spec);
    }
    for (let c = 0; c < 3; c++) img[o + c] += rgb[c] * 255 / (AA * AA);
  }
});
writeFileSync(out, encodePng(img, W * shots.length, H));
console.log(`drawn in ${((Date.now() - began) / 1000).toFixed(1)} s`);
