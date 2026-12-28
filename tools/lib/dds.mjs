/** DXT1 / DXT5 encoder with a full mip chain. Row 0 is v = 0, as KSP expects. */
const to565 = (r, g, b) => ((r * 31 + 127) / 255 << 11) | ((g * 63 + 127) / 255 << 5) | ((b * 31 + 127) / 255 | 0);
const from565 = (c) => [((c >> 11) * 255 / 31), ((c >> 5 & 63) * 255 / 63), ((c & 31) * 255 / 31)];

function colorBlock(px, out, o) {
  // Fit endpoints along the block's principal axis.
  const mean = [0, 0, 0];
  for (let k = 0; k < 16; k++) for (let c = 0; c < 3; c++) mean[c] += px[k * 4 + c] / 16;
  const cov = [0, 0, 0, 0, 0, 0];
  for (let k = 0; k < 16; k++) {
    const r = px[k * 4] - mean[0], g = px[k * 4 + 1] - mean[1], b = px[k * 4 + 2] - mean[2];
    cov[0] += r * r; cov[1] += r * g; cov[2] += r * b; cov[3] += g * g; cov[4] += g * b; cov[5] += b * b;
  }
  let ax = [1, 1, 1];
  for (let it = 0; it < 4; it++) {
    const [x, y, z] = ax;
    ax = [cov[0] * x + cov[1] * y + cov[2] * z, cov[1] * x + cov[3] * y + cov[4] * z, cov[2] * x + cov[4] * y + cov[5] * z];
    const l = Math.max(...ax.map(Math.abs)) || 1; ax = ax.map((v) => v / l);
  }
  let lo = 1e9, hi = -1e9; const l2 = ax[0] ** 2 + ax[1] ** 2 + ax[2] ** 2 || 1;
  for (let k = 0; k < 16; k++) {
    const d = ((px[k * 4] - mean[0]) * ax[0] + (px[k * 4 + 1] - mean[1]) * ax[1] + (px[k * 4 + 2] - mean[2]) * ax[2]) / l2;
    lo = Math.min(lo, d); hi = Math.max(hi, d);
  }
  const end = (d) => to565(...[0, 1, 2].map((c) => Math.min(255, Math.max(0, mean[c] + ax[c] * d))));
  let c0 = end(hi), c1 = end(lo);
  if (c0 < c1) [c0, c1] = [c1, c0];
  let bits = 0;
  if (c0 !== c1) {
    const a = from565(c0), b = from565(c1);
    const pal = [a, b, a.map((v, c) => (2 * v + b[c]) / 3), a.map((v, c) => (v + 2 * b[c]) / 3)];
    for (let k = 0; k < 16; k++) {
      let best = 0, err = 1e9;
      for (let j = 0; j < 4; j++) {
        const e = (px[k * 4] - pal[j][0]) ** 2 + (px[k * 4 + 1] - pal[j][1]) ** 2 + (px[k * 4 + 2] - pal[j][2]) ** 2;
        if (e < err) { err = e; best = j; }
      }
      bits |= best << (2 * k);
    }
  }
  out.writeUInt16LE(c0, o); out.writeUInt16LE(c1, o + 2); out.writeUInt32LE(bits >>> 0, o + 4);
}

function alphaBlock(px, out, o) {
  let lo = 255, hi = 0;
  for (let k = 0; k < 16; k++) { lo = Math.min(lo, px[k * 4 + 3]); hi = Math.max(hi, px[k * 4 + 3]); }
  lo = Math.round(lo); hi = Math.round(hi);
  out[o] = hi; out[o + 1] = lo;
  let bits = 0n;
  if (hi > lo) for (let k = 0; k < 16; k++) {
    const s = Math.min(7, Math.max(0, Math.round((hi - px[k * 4 + 3]) * 7 / (hi - lo)))); // 0 = hi … 7 = lo
    bits |= BigInt(s === 0 ? 0 : s === 7 ? 1 : s + 1) << BigInt(3 * k);
  }
  for (let b = 0; b < 6; b++) out[o + 2 + b] = Number((bits >> BigInt(8 * b)) & 255n);
}

function level(img, size, alpha) {
  const n = Math.max(1, size >> 2), stride = alpha ? 16 : 8, out = Buffer.alloc(n * n * stride), px = new Float32Array(64);
  for (let by = 0; by < n; by++) for (let bx = 0; bx < n; bx++) {
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const s = 4 * (Math.min(size - 1, by * 4 + y) * size + Math.min(size - 1, bx * 4 + x));
      for (let c = 0; c < 4; c++) px[4 * (y * 4 + x) + c] = img[s + c];
    }
    const o = (by * n + bx) * stride;
    if (alpha) alphaBlock(px, out, o);
    colorBlock(px, out, alpha ? o + 8 : o);
  }
  return out;
}

/** Encode a square power-of-two RGBA image (values 0–255). */
export function encodeDds(img, size, { alpha = true } = {}) {
  const levels = [];
  let cur = img, s = size;
  for (;;) {
    levels.push(level(cur, s, alpha));
    if (s === 1) break;
    const h = s >> 1, next = new Float32Array(h * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) for (let c = 0; c < 4; c++) {
      const a = 4 * (2 * y * s + 2 * x) + c;
      next[4 * (y * h + x) + c] = (cur[a] + cur[a + 4] + cur[a + 4 * s] + cur[a + 4 * s + 4]) / 4;
    }
    cur = next; s = h;
  }
  const head = Buffer.alloc(128);
  head.write('DDS ', 0, 'latin1');
  [124, 0xa1007, size, size, levels[0].length, 0, levels.length].forEach((v, k) => head.writeUInt32LE(v, 4 + 4 * k));
  head.writeUInt32LE(32, 76); head.writeUInt32LE(4, 80); head.write(alpha ? 'DXT5' : 'DXT1', 84, 'latin1');
  head.writeUInt32LE(0x401008, 108);
  return Buffer.concat([head, ...levels]);
}
