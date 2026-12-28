/**
 * Gives a finished model its textures: packs every island into one square,
 * bakes ambient occlusion by ray casting, then paints each texel's material.
 */
import { Bvh } from './bvh.mjs';
import { M } from './materials.mjs';

/** `KX_DRAFT=1` bakes at half size with fewer rays, for quick previews. */
const DRAFT = Boolean(process.env.KX_DRAFT);
export const SIZE = DRAFT ? 1024 : 2048;
const GUTTER = 4;
const COPIES = 4;          // Occlusion is averaged over up to this many copies of a part.
const RAYS = DRAFT ? 12 : 16;    // Few, because neighbouring texels are averaged afterwards.
const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

/** Place islands on shelves at the largest scale that fits. Returns pixels per metre. */
function pack(islands) {
  const attempt = (ppm) => {
    const items = islands.map((isl) => {
      const w = clamp(Math.round(isl.w * ppm * isl.density), 6, SIZE - 2 * GUTTER), h = clamp(Math.round(isl.h * ppm * isl.density), 6, SIZE - 2 * GUTTER);
      return { isl, flip: h > w, w: Math.max(w, h) + GUTTER, h: Math.min(w, h) + GUTTER };
    }).sort((a, b) => b.h - a.h || b.w - a.w);
    // Skyline packing: drop each rectangle at the lowest place it fits.
    let sky = [{ x: 0, y: 0, w: SIZE }];
    for (const it of items) {
      let best = null;
      for (let k = 0; k < sky.length; k++) {
        const x = sky[k].x; let y = 0, left = it.w;
        if (x + it.w > SIZE) break;
        for (let j = k; left > 0; j++) { y = Math.max(y, sky[j].y); left -= sky[j].w; }
        if (y + it.h <= SIZE && (!best || y < best.y)) best = { x, y };
      }
      if (!best) return null;
      Object.assign(it, best);
      const end = it.x + it.w, next = [];
      for (const s of sky) {
        if (s.x + s.w <= it.x || s.x >= end) { next.push(s); continue; }
        if (s.x < it.x) next.push({ x: s.x, y: s.y, w: it.x - s.x });
        if (s.x + s.w > end) next.push({ x: end, y: s.y, w: s.x + s.w - end });
      }
      next.push({ x: it.x, y: it.y + it.h, w: it.w });
      sky = next.sort((a, b) => a.x - b.x).reduce((o, s) => { const l = o.at(-1); if (l && l.y === s.y) l.w += s.w; else o.push(s); return o; }, []);
    }
    return items;
  };
  let lo = 50, hi = 6000, done = null;
  for (let k = 0; k < 14; k++) { const mid = (lo + hi) / 2, r = attempt(mid); if (r) { lo = mid; done = r; } else hi = mid; }
  for (const it of done) it.isl.rect = { x: it.x + GUTTER / 2, y: it.y + GUTTER / 2, w: it.w - GUTTER, h: it.h - GUTTER, flip: it.flip };
  return lo;
}

/** Visit the texels a triangle covers, passing barycentric weights. */
function raster(size, a, b, c, visit) {
  const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  if (Math.abs(det) < 1e-9) return;
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) - 0.5)), x1 = Math.min(size - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) - 0.5)), y1 = Math.min(size - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + 0.5 - a[0], py = y + 0.5 - a[1];
    const u = (px * (c[1] - a[1]) - (c[0] - a[0]) * py) / det, v = ((b[0] - a[0]) * py - px * (b[1] - a[1])) / det;
    if (u >= -0.001 && v >= -0.001 && u + v <= 1.001) visit(y * size + x, u, v);
  }
}

/** Grow painted texels outwards so that filtering never picks up empty space. */
function dilate(filled, size, layers, rounds) {
  let edge = [];
  for (let k = 0; k < filled.length; k++) if (filled[k]) edge.push(k);
  for (let r = 0; r < rounds && edge.length; r++) {
    const next = [];
    for (const k of edge) {
      const x = k % size;
      for (const j of [x ? k - 1 : -1, x < size - 1 ? k + 1 : -1, k - size, k + size]) {
        if (j < 0 || j >= filled.length || filled[j]) continue;
        filled[j] = 1; next.push(j);
        for (const [data, n] of layers) for (let c = 0; c < n; c++) data[j * n + c] = data[k * n + c];
      }
    }
    edge = next;
  }
}

/**
 * `objects` is `[{ mesh, offset, solid }]` with meshes in place relative to `offset`.
 * Objects that are not `solid` receive occlusion but do not cast it.
 */
export function bake(objects, { reach }) {
  // Flatten everything into model space.
  const P = [], N = [], T = [], owner = [], wear = [], uv = [], cast = [];
  for (const { mesh, offset = [0, 0, 0], solid = true } of objects) {
    const base = owner.length;
    for (let k = 0; k < mesh.v.length; k++) { P.push(mesh.v[k] + offset[k % 3]); N.push(mesh.n[k]); }
    for (const x of mesh.uv) uv.push(x);
    for (const x of mesh.k) owner.push(x);
    for (const x of mesh.e) wear.push(x);
    for (const x of mesh.i) { T.push(x + base); if (solid) cast.push(x + base); }
  }
  const islands = [...new Set(owner)];
  islands.forEach((isl, k) => { isl.id = k; });
  pack(islands);
  const pixel = (j) => { const { x, y, w, h, flip } = owner[j].rect, a = uv[j * 2], b = uv[j * 2 + 1]; return flip ? [x + b * w, y + a * h] : [x + a * w, y + b * h]; };

  // Occlusion, at half resolution.
  const AS = SIZE / 2, slots = new Int32Array(AS * AS * COPIES).fill(-1), bary = new Float32Array(AS * AS * COPIES * 2), who = new Int32Array(AS * AS).fill(-1);
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => pixel(T[t + j]).map((q) => q / 2));
    raster(AS, a, b, c, (k, u, v) => {
      for (let q = k * COPIES, end = q + COPIES; q < end; q++) if (slots[q] < 0) { slots[q] = t; bary[q * 2] = u; bary[q * 2 + 1] = v; break; }
      who[k] = owner[T[t]].id;
    });
  }
  const bvh = new Bvh(P, cast);
  let ao = new Float32Array(AS * AS).fill(1);
  const lerp3 = (A, t, u, v) => [0, 1, 2].map((j) => A[T[t] * 3 + j] * (1 - u - v) + A[T[t + 1] * 3 + j] * u + A[T[t + 2] * 3 + j] * v);
  const golden = 2.399963229728653;
  for (let k = 0; k < AS * AS; k++) {
    let copies = 0;
    while (copies < COPIES && slots[k * COPIES + copies] >= 0) copies++;
    if (!copies) continue;
    const spin = ((k * 0.754877666 + Math.floor(k / AS) * 0.569840296) % 1) * Math.PI * 2;
    let open = 0;
    for (let q = 0; q < copies; q++) {
      const s = k * COPIES + q, t = slots[s], p = lerp3(P, t, bary[s * 2], bary[s * 2 + 1]), n = lerp3(N, t, bary[s * 2], bary[s * 2 + 1]);
      const l = Math.hypot(...n) || 1, [nx, ny, nz] = n.map((x) => x / l);
      const sg = nz >= 0 ? 1 : -1, ka = -1 / (sg + nz), kb = nx * ny * ka;   // Orthonormal basis around the normal.
      const ox = p[0] + nx * 0.0015, oy = p[1] + ny * 0.0015, oz = p[2] + nz * 0.0015;
      for (let r = q; r < RAYS; r += copies) {
        const z2 = (r + 0.5) / RAYS, rad = Math.sqrt(z2), up = Math.sqrt(1 - z2), ang = r * golden + spin, cx = rad * Math.cos(ang), cy = rad * Math.sin(ang);
        const dx = cx * (1 + sg * nx * nx * ka) + cy * kb + up * nx, dy = cx * sg * kb + cy * (sg + ny * ny * ka) + up * ny, dz = -cx * sg * nx - cy * ny + up * nz;
        // Shorter rays make distant surfaces count for less.
        if (!bvh.cast(ox, oy, oz, dx, dy, dz, reach * (0.15 + 0.85 * ((r * 0.618034) % 1)), true)) open++;
      }
    }
    ao[k] = open / RAYS;
  }
  // Smooth the sampling noise within each island.
  for (let pass = 0; pass < 3; pass++) {
    const out = ao.slice();
    for (let y = 1; y < AS - 1; y++) for (let x = 1; x < AS - 1; x++) {
      const k = y * AS + x; if (who[k] < 0) continue;
      let sum = 0, n = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const q = k + j * AS + i; if (who[q] === who[k]) { sum += ao[q]; n++; } }
      out[k] = sum / n;
    }
    ao = out;
  }
  dilate(Uint8Array.from(who, (x) => (x < 0 ? 0 : 1)), AS, [[ao, 1]], 3);
  const aoAt = (x, y) => {
    const fx = clamp(x / 2 - 0.25, 0, AS - 1.001), fy = clamp(y / 2 - 0.25, 0, AS - 1.001), i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, k = j * AS + i;
    return (ao[k] * (1 - a) + ao[k + 1] * a) * (1 - b) + (ao[k + AS] * (1 - a) + ao[k + AS + 1] * a) * b;
  };

  // Paint.
  const diffuse = new Float32Array(SIZE * SIZE * 4), normal = new Float32Array(SIZE * SIZE * 4), height = new Float32Array(SIZE * SIZE), glow = new Float32Array(SIZE * SIZE);
  const id = new Int32Array(SIZE * SIZE).fill(-1);
  for (let t = 0; t < T.length; t += 3) {
    const isl = owner[T[t]], fn = typeof isl.mat === 'string' ? M[isl.mat] : isl.mat, { rect } = isl;
    if (!fn) throw new Error(`unknown material ${isl.mat}`);
    raster(SIZE, pixel(T[t]), pixel(T[t + 1]), pixel(T[t + 2]), (k, b, c) => {
      if (id[k] >= 0) return;
      id[k] = isl.id;
      const x = k % SIZE, y = (k / SIZE) | 0, fx = (x + 0.5 - rect.x) / rect.w, fy = (y + 0.5 - rect.y) / rect.h, u = clamp(rect.flip ? fy : fx), v = clamp(rect.flip ? fx : fy);
      const [px, py, pz] = lerp3(P, t, b, c), s = u * isl.w, r = v * isl.h, open = aoAt(x, y);
      let e = wear[T[t]] * (1 - b - c) + wear[T[t + 1]] * b + wear[T[t + 2]] * c;
      if (isl.rim) e = Math.max(e, 1 - clamp((Math.min(s, isl.w - s, r, isl.h - r) - isl.rim) / 0.003));
      const m = fn({ x: px, y: py, z: pz, s, t: r, u, v, w: isl.w, h: isl.h, a: (Math.atan2(pz, px) / (2 * Math.PI) + 1) % 1, e, ao: open });
      // Crevices collect grime as well as shadow.
      const grime = clamp((0.62 - open) * 1.5) * 0.35, shade = 1.16 * (0.3 + 0.7 * open ** 0.85), dirt = [40, 35, 31];
      for (let j = 0; j < 3; j++) diffuse[k * 4 + j] = clamp((m.rgb[j] * (1 - grime) + dirt[j] * grime) * shade, 0, 255);
      diffuse[k * 4 + 3] = clamp(m.gloss * (0.35 + 0.65 * open) * (1 - grime)) * 255;
      height[k] = m.h; glow[k] = m.glow;
    });
  }
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const k = y * SIZE + x; if (id[k] < 0) continue;
    const same = (j) => (j >= 0 && j < id.length && id[j] === id[k] ? j : k), isl = islands[id[k]], ppm = isl.rect.flip ? isl.rect.w / isl.h : isl.rect.w / isl.w, ppmY = isl.rect.flip ? isl.rect.h / isl.w : isl.rect.h / isl.h;
    const l = same(k - 1), r = same(k + 1), d = same(k - SIZE), u = same(k + SIZE);
    const nx = r === l ? 0 : -(height[r] - height[l]) / (r - l) * ppm, ny = u === d ? 0 : -(height[u] - height[d]) / ((u - d) / SIZE) * ppmY, q = Math.hypot(nx, ny, 1);
    // DXT5nm: X lives in alpha, Y in green.
    normal[k * 4] = 255; normal[k * 4 + 1] = (ny / q * 0.5 + 0.5) * 255; normal[k * 4 + 2] = 255; normal[k * 4 + 3] = (nx / q * 0.5 + 0.5) * 255;
  }
  dilate(Uint8Array.from(id, (x) => (x < 0 ? 0 : 1)), SIZE, [[diffuse, 4], [normal, 4], [glow, 1]], 24);
  for (let k = 0; k < id.length; k++) if (!normal[k * 4]) { normal[k * 4] = normal[k * 4 + 2] = 255; normal[k * 4 + 1] = normal[k * 4 + 3] = 127.5; diffuse.set([70, 70, 72, 90], k * 4); }
  const GS = SIZE / 2, emissive = new Float32Array(GS * GS * 4);
  for (let k = 0; k < GS * GS; k++) {
    const j = ((k / GS) | 0) * 2 * SIZE + (k % GS) * 2, g = clamp((glow[j] + glow[j + 1] + glow[j + SIZE] + glow[j + SIZE + 1]) / 4) * 255;
    emissive.set([g, g, g, 255], k * 4);
  }

  // Write final UVs back into the meshes.
  let k = 0;
  for (const { mesh } of objects) { mesh.uv = Array.from({ length: mesh.k.length }, () => pixel(k++).map((q) => q / SIZE)).flat(); }
  return { diffuse, normal, emissive, emissiveSize: GS, islands: islands.length, triangles: T.length / 3 };
}
