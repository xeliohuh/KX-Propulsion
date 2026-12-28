/** A tiny stroke font for stencilled markings. Strokes are on a 4 × 6 grid. */
const G = {
  A: '0004 0426 2644 4440 0242', B: '0006 0636 3645 4533 0333 3342 4231 3100', E: '0006 0646 0333 0040', K: '0006 0346 0340',
  M: '0006 0623 2346 4640', O: '0006 0646 4640 4000', P: '0006 0646 4643 4303', R: '0006 0646 4643 4303 2340', S: '4606 0603 0343 4340 4000',
  T: '2026 0646', U: '0600 0040 4046', X: '0046 0640', 1: '2026 2615', 2: '0646 4643 4303 0300 0040', 3: '0646 4640 0343 0040', '-': '1333',
  G: '4606 0600 0040 4043 4323', F: '0006 0646 0333', I: '2026 0040 0646', N: '0006 0640 4046',
  C: '4606 0600 0040', V: '0620 2046', L: '0600 0040', H: '0006 4046 0343', Y: '0623 4623 2320', D: '0006 0626 2644 4442 4220 2000',
};
const strokes = Object.fromEntries(Object.entries(G).map(([c, s]) => [c, s.split(' ').map((q) => [...q].map(Number))]));

/** Coverage (0 or 1) at `x` (in character heights) and `y` (0–1, bottom to top). */
export function stencil(text, x, y) {
  if (y < -0.1 || y > 1.1) return 0;
  const pitch = 0.95, n = Math.floor(x / pitch), glyph = strokes[text[n]];
  if (n < 0 || !glyph) return 0;
  const px = (x - n * pitch) * 6 - 0.7, py = y * 6;
  for (const [x0, y0, x1, y1] of glyph) {
    const dx = x1 - x0, dy = y1 - y0, t = Math.min(1, Math.max(0, ((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy)));
    if (Math.hypot(px - x0 - dx * t, py - y0 - dy * t) < 0.62) return 1;
  }
  return 0;
}
