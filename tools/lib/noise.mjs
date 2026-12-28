/** Deterministic, tileable noise. Every function takes and returns values in 0–1. */
const hash = (x, y, seed) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647 ^ 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
const mod = (a, n) => ((a % n) + n) % n;
const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** Value noise with `px` × `py` cells across the unit square. */
export function value(u, v, px, py, seed = 0) {
  const x = u * px, y = v * py, xi = Math.floor(x), yi = Math.floor(y);
  const fx = smooth(x - xi), fy = smooth(y - yi);
  const c = (i, j) => hash(mod(xi + i, px), mod(yi + j, py), seed);
  const a = c(0, 0) + (c(1, 0) - c(0, 0)) * fx, b = c(0, 1) + (c(1, 1) - c(0, 1)) * fx;
  return a + (b - a) * fy;
}

export function fbm(u, v, px, py, octaves = 4, seed = 0, gain = 0.5) {
  let sum = 0, amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * value(u, v, px << o, py << o, seed + o * 17); total += amp; amp *= gain;
  }
  return sum / total;
}

/** Cellular noise: distances to the nearest and second-nearest feature points. */
export function cells(u, v, px, py, seed = 0) {
  const x = u * px, y = v * py, xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = mod(xi + i, px), cy = mod(yi + j, py);
    const d = Math.hypot(xi + i + hash(cx, cy, seed) - x, yi + j + hash(cx, cy, seed + 1) - y);
    if (d < f1) { f2 = f1; f1 = d; id = hash(cx, cy, seed + 2); } else if (d < f2) f2 = d;
  }
  return { f1, f2, id };
}

/** Fractal value noise in 3D, for detail that has to run across texture seams. */
export function fbm3(x, y, z, octaves = 4, seed = 0, gain = 0.5) {
  let sum = 0, amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const fx = smooth(x - xi), fy = smooth(y - yi), fz = smooth(z - zi), s = seed + o * 17;
    const plane = (k) => {
      const a = hash(xi, yi, s + k * 7919), b = hash(xi + 1, yi, s + k * 7919), c = hash(xi, yi + 1, s + k * 7919), d = hash(xi + 1, yi + 1, s + k * 7919);
      const p = a + (b - a) * fx; return p + (c + (d - c) * fx - p) * fy;
    };
    const near = plane(zi);
    sum += amp * (near + (plane(zi + 1) - near) * fz); total += amp; amp *= gain;
    x *= 2; y *= 2; z *= 2;
  }
  return sum / total;
}
