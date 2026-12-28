/** Tileable noise that scrolls through the plume shaders. V runs along the exhaust. */
import { fbm, fbm3, value } from './noise.mjs';

const SIZE = 512;
const clamp = (x) => Math.min(1, Math.max(0, x));

function paint(sample) {
  const g = new Float32Array(SIZE * SIZE);
  let lo = 1e9, hi = -1e9;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const s = sample(x / SIZE, y / SIZE);
    g[y * SIZE + x] = s; lo = Math.min(lo, s); hi = Math.max(hi, s);
  }
  const image = new Float32Array(SIZE * SIZE * 4);
  g.forEach((s, k) => { const c = clamp((s - lo) / (hi - lo)) * 255; image.set([c, c, c, 255], k * 4); });
  return { image, size: SIZE };
}
/** Offset the lookup by low-frequency noise to break up straight edges. */
const warp = (u, v, amount, seed) => [
  u + (fbm(u, v, 4, 4, 3, seed) - 0.5) * amount, v + (fbm(u, v, 4, 4, 3, seed + 7) - 0.5) * amount];

/**
 * Four smoke puffs in a 2 × 2 sheet. Each is a small 3D cloud, lit from above and then seen from
 * the front, so the shading holds together when hundreds of them overlap.
 */
function paintSmoke() {
  const N = SIZE / 2, D = 40, image = new Float32Array(SIZE * SIZE * 4);
  for (let tile = 0; tile < 4; tile++) {
    const density = new Float32Array(N * N * D), light = new Float32Array(N * N * D);
    for (let z = 0; z < D; z++) for (let x = 0; x < N; x++) {
      let above = 0;
      for (let y = N - 1; y >= 0; y--) {
        const px = (x + 0.5) / N * 2 - 1, py = (y + 0.5) / N * 2 - 1, pz = (z + 0.5) / D * 2 - 1, r = Math.hypot(px, py, pz);
        if (r > 0.97) continue;
        const billow = 1 - Math.abs(fbm3(px * 2.3 + 9, py * 2.3 + 9, pz * 2.3 + 9, 4, 101 + tile * 13, 0.55) * 2 - 1);
        const d = clamp((0.6 - r + (billow - 0.68) * 1.7) * 2) * clamp((0.97 - r) * 3), k = (z * N + y) * N + x;
        density[k] = d; light[k] = Math.exp(-above * 0.045); above += d * (128 / N) * 2;
      }
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let through = 1, lit = 0;
      for (let z = 0; z < D; z++) {
        const k = (z * N + y) * N + x, a = 1 - Math.exp(-density[k] * 0.19);
        lit += through * a * (0.8 + 0.24 * light[k]); through *= 1 - a;
      }
      const rim = clamp((1 - Math.hypot((x + 0.5) / N * 2 - 1, (y + 0.5) / N * 2 - 1)) / 0.75), cover = (1 - through) * rim * rim * (3 - 2 * rim), body = 1 - through, c = body > 0.002 ? lit / body : 0.85, o = ((y + (tile >> 1) * N) * SIZE + x + (tile & 1) * N) * 4;
      image.set([c * 255, c * 255, c * 255, cover * 255], o);
    }
  }
  return { image, size: SIZE };
}

export const paintPlumeTextures = () => ({
  'kx-smoke': paintSmoke(),
  // Rolling billows for the sooty, turbulent outer flame.
  'kx-turbulence': paint((u, v) => {
    const [a, b] = warp(u, v, 0.22, 3);
    const billow = 1 - Math.abs(fbm(a, b, 5, 4, 5, 11, 0.55) * 2 - 1);
    return billow * 0.65 + fbm(a, b, 9, 5, 4, 23) * 0.5;
  }),
  // Long filaments for high-speed core flow.
  'kx-filaments': paint((u, v) => {
    const [a] = warp(u, v, 0.05, 41);
    return fbm(a, v, 28, 2, 4, 43, 0.6) * 0.75 + fbm(u, v, 9, 3, 4, 47) * 0.45;
  }),
  // Ragged clumps of soot. The shader reads coverage from alpha.
  'kx-soot': (() => {
    const soot = paint((u, v) => {
      const [a, b] = warp(u, v, 0.18, 81);
      return fbm(a, b, 11, 4, 5, 83, 0.6) * 0.7 + (1 - Math.abs(fbm(a, b, 5, 3, 4, 89) * 2 - 1)) * 0.4;
    });
    for (let k = 0; k < soot.image.length; k += 4) { const c = clamp((soot.image[k] / 255 - 0.3) * 1.7) * 255; soot.image.set([c, c, c, c], k); }
    return soot;
  })(),
  // Very soft variation for near-transparent hydrogen and vacuum plumes.
  'kx-veil': paint((u, v) => {
    const [a, b] = warp(u, v, 0.12, 61);
    return fbm(a, b, 6, 2, 3, 67, 0.4) * 0.8 + value(a, b, 3, 2, 71) * 0.4;
  }),
});
