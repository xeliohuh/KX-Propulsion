/** Bounding volume hierarchy for ray queries, used to bake ambient occlusion and draw previews. */
const LEAF = 4;

export class Bvh {
  /** `v` holds xyz positions and `idx` triangle indices. */
  constructor(v, idx) {
    const count = idx.length / 3;
    this.v = Float64Array.from(v); this.idx = Uint32Array.from(idx);
    this.order = Uint32Array.from({ length: count }, (_, k) => k);
    const c = new Float64Array(count * 3);
    for (let k = 0; k < count * 3; k++) c[k] = (this.v[idx[k - (k % 3)] * 3 + (k % 3)] + this.v[idx[k - (k % 3) + 1] * 3 + (k % 3)] + this.v[idx[k - (k % 3) + 2] * 3 + (k % 3)]) / 3;
    this.box = new Float64Array(count * 12 + 12); this.first = new Uint32Array(count * 2 + 2); this.size = new Uint32Array(count * 2 + 2); this.axis = new Uint8Array(count * 2 + 2);
    this.used = 1;
    this.split(0, 0, count, c);
    // Flat copies of each triangle's corner and edges, in leaf order.
    this.t = new Float64Array(count * 9);
    this.order.forEach((tri, k) => {
      const [a, b, d] = [0, 1, 2].map((j) => this.idx[tri * 3 + j] * 3);
      for (let j = 0; j < 3; j++) { this.t[k * 9 + j] = this.v[a + j]; this.t[k * 9 + 3 + j] = this.v[b + j] - this.v[a + j]; this.t[k * 9 + 6 + j] = this.v[d + j] - this.v[a + j]; }
    });
    this.stack = new Uint32Array(64);
  }

  split(node, lo, hi, c) {
    const { box, order, idx, v } = this, o = node * 6;
    for (let j = 0; j < 3; j++) { box[o + j] = Infinity; box[o + 3 + j] = -Infinity; }
    for (let k = lo; k < hi; k++) for (let e = 0; e < 3; e++) for (let j = 0; j < 3; j++) {
      const x = v[idx[order[k] * 3 + e] * 3 + j];
      if (x < box[o + j]) box[o + j] = x;
      if (x > box[o + 3 + j]) box[o + 3 + j] = x;
    }
    if (hi - lo <= LEAF) { this.first[node] = lo; this.size[node] = hi - lo; return; }
    const span = [0, 1, 2].map((j) => box[o + 3 + j] - box[o + j]), axis = span.indexOf(Math.max(...span));
    order.subarray(lo, hi).sort((a, b) => c[a * 3 + axis] - c[b * 3 + axis]);
    this.axis[node] = axis;
    const kids = this.used; this.used += 2;
    this.first[node] = kids; this.size[node] = 0;
    const mid = (lo + hi) >> 1;
    this.split(kids, lo, mid, c); this.split(kids + 1, mid, hi, c);
  }

  /** Nearest hit as `{ d, tri, u, v }`, or null. With `any`, returns true at the first hit. */
  cast(ox, oy, oz, dx, dy, dz, max, any = false) {
    const { box, first, size, t, stack } = this, ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let top = 0, best = max, hit = -1, hu = 0, hv = 0;
    stack[top++] = 0;
    while (top) {
      const node = stack[--top], o = node * 6;
      const x0 = (box[o] - ox) * ix, x1 = (box[o + 3] - ox) * ix, y0 = (box[o + 1] - oy) * iy, y1 = (box[o + 4] - oy) * iy, z0 = (box[o + 2] - oz) * iz, z1 = (box[o + 5] - oz) * iz;
      const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0), far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), best);
      if (near > far) continue;
      if (!size[node]) {
        // Visit the nearer child first, so that later boxes can be skipped.
        const a = first[node], axis = this.axis[node], swap = (axis === 0 ? dx : axis === 1 ? dy : dz) < 0;
        stack[top++] = swap ? a : a + 1; stack[top++] = swap ? a + 1 : a; continue;
      }
      for (let k = first[node], end = k + size[node]; k < end; k++) {
        const q = k * 9, ax = t[q + 3], ay = t[q + 4], az = t[q + 5], bx = t[q + 6], by = t[q + 7], bz = t[q + 8];
        const px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx, det = ax * px + ay * py + az * pz;
        if (det > -1e-14 && det < 1e-14) continue;
        const inv = 1 / det, sx = ox - t[q], sy = oy - t[q + 1], sz = oz - t[q + 2], u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const rx = sy * az - sz * ay, ry = sz * ax - sx * az, rz = sx * ay - sy * ax, w = (dx * rx + dy * ry + dz * rz) * inv;
        if (w < 0 || u + w > 1) continue;
        const d = (bx * rx + by * ry + bz * rz) * inv;
        if (d <= 1e-5 || d >= best) continue;
        if (any) return true;
        best = d; hit = this.order[k]; hu = u; hv = w;
      }
    }
    return any ? false : hit < 0 ? null : { d: best, tri: hit, u: hu, v: hv };
  }
}
