/**
 * The KX engines. The frame is modelled around the top attachment node, or the middle of a
 * booster; everything that gimbals is modelled around the pivot. -Y is down in both.
 */
import {
  lathe, box, place, turn, radial, merge, sub, add, norm, polar, move, dist, bell, radiusOf, slice, disc, torus, ball, boltRing,
  joint, bellows, pipe, line, cable, volute, strut, rib, valve, avionics, bottle, clamp, hug,
} from './hardware.mjs';
import { withTangents, lookRotation, sweep } from './mesh.mjs';
import { make } from './materials.mjs';
import { bake } from './bake.mjs';
import { Prop } from './mu.mjs';

const TURN_DOWN = [Math.SQRT1_2, 0, 0, Math.SQRT1_2];   // +Z becomes -Y
const TURN_BACK = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2];

const material = (name, shininess, glow = [0, 0, 0]) => ({
  name, shader: 'KSP/Emissive/Bumped Specular',
  props: [['_MainTex', Prop.TEXTURE, 0], ['_BumpMap', Prop.TEXTURE, 1], ['_Emissive', Prop.TEXTURE, 2],
    ['_Color', Prop.COLOR, [1, 1, 1, 1]], ['_SpecColor', Prop.COLOR, [0.75, 0.75, 0.75, 1]], ['_Shininess', Prop.RANGE, shininess],
    ['_EmissiveColor', Prop.COLOR, [...glow, 1]], ['_Opacity', Prop.RANGE, 1], ['_RimFalloff', Prop.RANGE, 0.1],
    ['_RimColor', Prop.COLOR, [0, 0, 0, 0]], ['_TemperatureColor', Prop.COLOR, [0, 0, 0, 0]], ['_BurnColor', Prop.COLOR, [1, 1, 1, 1]]],
});

const heat = (hot) => ({
  name: 'KXHeat',
  curves: [['r', hot[0], 0.35], ['g', hot[1], 0.6], ['b', hot[2], 0.75]].map(([ch, peak, start]) => ({
    property: `_EmissiveColor.${ch}`, keys: [[0, 0, 0], [start, peak * 0.12, peak * 0.6], [1, peak, peak * 1.2]],
  })).concat({ property: '_EmissiveColor.a', keys: [[0, 1, 0], [1, 1, 0]] }),
});

/** Electromechanical gimbal actuator: two halves, each along +Z, that FXModuleLookAtConstraint keeps aligned. */
function actuator(index, from, to, r, pivotY) {
  const len = dist(from, to), Z = { dir: [0, 0, 1] };
  const eye = merge(place(lathe([[0, r * 0.6], [r * 1.05, r * 0.6], [r * 1.05, -r * 0.6], [0, -r * 0.6]], 'titanium', { bevel: 0.002 }), { dir: [1, 0, 0] }), place(disc(r * 0.45, r * 1.7, 'fastener'), { dir: [1, 0, 0] }));
  const L = len * 0.56;
  const body = merge(eye, place(lathe([[0, L], [r * 0.8, L], [r * 0.8, L - r * 0.5], [r * 1.18, L - r * 0.6], [r * 1.18, L - r * 1.3], [r, L - r * 1.4], [r, L * 0.52], [r * 1.12, L * 0.51], [r * 1.12, L * 0.46], [r, L * 0.45], [r, r * 3], [r * 1.25, r * 2.8], [r * 1.25, r * 1.7], [r * 0.6, r * 1.3], [r * 0.6, 0]], 'grey', { bevel: 0.002 }), Z),
    move(box([r * 1.5, r * 1.7, L * 0.36], 'charcoal', { bevel: 0.003 }), [0, r * 1.5, L * 0.3]),
    place(boltRing(r * 1.02, L - r * 0.58, 8, r * 0.1), Z));
  const rod = merge(eye, place(lathe([[0, len * 0.6], [r * 0.5, len * 0.6], [r * 0.5, r * 3.2], [r * 0.85, r * 3], [r * 0.85, r * 1.9], [r * 0.55, r * 1.3], [r * 0.55, 0]], 'polished', { bevel: 0.002 }), Z));
  const local = (p) => [p[0], p[1] - pivotY, p[2]];
  return {
    upper: { name: `ActuatorUpper${index}`, pos: from, rot: lookRotation(sub(to, from)), mesh: body, material: 0 },
    lower: { name: `ActuatorLower${index}`, pos: local(to), rot: lookRotation(sub(from, to)), mesh: rod, material: 0 },
    // World-space copies, so that baking sees the actuators where they sit at rest.
    aim: [[from, sub(to, from)], [to, sub(from, to)]],
  };
}

/** Put a mesh modelled along +Z where the game will put it at rest. */
function posed(mesh, pos, dir) {
  const z = norm(dir), up = Math.abs(z[1]) < 0.99 ? [0, 1, 0] : [0, 0, 1];
  const x = norm([up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]]);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const spin = (a, o) => a.map((_, k) => { const b = k - (k % 3), j = k % 3; return a[b] * x[j] + a[b + 1] * y[j] + a[b + 2] * z[j] + o[j]; });
  return { ...mesh, v: spin(mesh.v, pos), n: spin(mesh.n, [0, 0, 0]) };
}

const GOO_GLOW = [0.35, 1, 0.3];
const collider = (profile) => { const m = lathe(profile, 'none', { seg: 14, crease: 0.1, bevel: 0 }); return { v: m.v, n: m.n, uv: m.uv, i: m.i }; };
const textureNames = (name) => [{ name: `${name}.dds` }, { name: `${name}-nrm.dds`, normal: true }, { name: `${name}-glow.dds` }];

/**
 * Boosters leave out `fairingBottom`: nothing is hidden by their shroud, because they have none.
 * `goo` and `gooLow` glow all the time. The first stays with the frame and the second swings with the nozzle.
 */
function assemble({ name, frame, powerhead, nozzle, pivotY, exitY, actuators, size, rimHeight, fairingBottom, hull, hot, goo, gooLow, shininess = 0.3 }) {
  const pairs = actuators.map((a, k) => actuator(k + 1, a.from, a.to, a.r, pivotY));
  const fairing = fairingBottom && lathe([[size, -rimHeight], [size, fairingBottom], [size - 0.012, fairingBottom], [size - 0.012, -rimHeight]], 'white', { seg: 64, rep: 8, density: 0.5, bevel: 0 });
  const pivot = [0, pivotY, 0], posedParts = pairs.flatMap((p) => [p.upper, p.lower].map((part, k) => ({ part, mesh: posed(part.mesh, ...p.aim[k]) })));
  const textures = bake([
    { mesh: frame }, { mesh: powerhead, offset: pivot }, { mesh: nozzle, offset: pivot },
    ...(goo ? [{ mesh: goo }, { mesh: gooLow, offset: pivot }] : []),
    ...posedParts.map(({ mesh }) => ({ mesh })), ...(fairing ? [{ mesh: fairing, solid: false }] : []),
  ], { reach: size * 0.7 });
  for (const { part, mesh } of posedParts) part.mesh.uv = mesh.uv;
  const root = {
    name,
    children: [
      { name: 'Frame', mesh: withTangents(frame), material: 0, children: [{ name: 'FrameCollider', collider: collider(hull.frame) }] },
      ...pairs.map((p) => p.upper),
      ...(goo ? [{ name: 'Goo', mesh: withTangents(goo), material: 2 }] : []),
      ...(fairing ? [{ name: 'fairing', tag: 'Icon_Hidden', material: 0, mesh: withTangents(fairing) }] : []),
      {
        name: 'Gimbal', pos: pivot, rot: TURN_DOWN,
        children: [
          { name: 'thrustTransform', pos: [0, 0, pivotY - exitY] },
          {
            name: 'GimbalBody', rot: TURN_BACK,
            children: [
              { name: 'Powerhead', mesh: withTangents(powerhead), material: 0 },
              { name: 'Nozzle', mesh: withTangents(nozzle), material: 1, animation: heat(hot) },
              { name: 'NozzleCollider', collider: collider(hull.nozzle.map(([r, y]) => [r, y - pivotY])) },
              ...pairs.map((p) => p.lower),
              ...(gooLow ? [{ name: 'GooLow', mesh: withTangents(gooLow), material: 2 }] : []),
            ],
          },
        ],
      },
    ],
  };
  for (const p of pairs) { withTangents(p.upper.mesh); withTangents(p.lower.mesh); }
  return {
    textures,
    model: {
      root, materials: [material('kxBody', 0.4), material('kxNozzle', shininess), ...(goo ? [material('kxGoo', 0.8, GOO_GLOW)] : [])],
      textures: textureNames(name),
    },
  };
}

/** Inner wall, exit lip and injector face shared by every bell. */
function hotSide(c, { tubes = 0, lip = 'steel', split } = {}) {
  const inner = bell(c).reverse(), cut = split ?? c.top;
  const part = (from, to, wall) => {
    const pts = inner.filter((p) => p[1] > from - 1e-5 && p[1] < to + 1e-5);
    return lathe(pts, wall, { seg: 72, rep: 4, crease: 60, bevel: 0, density: 0.75 });
  };
  const flip = (f) => (p) => f({ ...p, v: 1 - p.v });
  return merge(
    split ? [part(c.bottom, inner.find((p) => p[1] >= cut)[1], flip(make.bore({ from: 0, to: 0.55 }))), part(inner.find((p) => p[1] >= cut)[1], c.top, flip(make.bore({ tubes, from: 0.55 })))] : part(c.bottom, c.top, flip(make.bore({ tubes }))),
    lathe([[c.exit + c.wall, c.bottom + 0.004], [c.exit + c.wall, c.bottom], [c.exit, c.bottom]], lip, { seg: 72, rep: 4, bevel: 0.002 }),
    // The injector closes the chamber so that the bore never shows daylight.
    lathe([[c.throat, c.top], [c.throat * 0.94, c.top + 0.03], [c.throat * 0.98, c.top + 0.05]], make.bore(), { seg: 36, bevel: 0, rep: 2 }),
    lathe([[c.throat, c.top + 0.05], [0, c.top + 0.05]], 'injector', { seg: 36, bevel: 0 }),
  );
}

/** Chamber barrel and converging section, from the injector flange down to the throat. */
function chamberProfile(c, steps = 9) {
  const out = [[c.chamber, c.top + c.neck + c.barrel]];
  for (let k = 0; k <= steps; k++) { const t = k / steps, s = t * t * (3 - 2 * t); out.push([c.chamber + (c.throat + c.wall - c.chamber) * s, c.top + c.neck * (1 - t)]); }
  return out;
}

/** Flat-topped stiffener hoop around a bell. */
const hoop = (r, y, w, h, mat = 'steel') => lathe([[r - 0.004, y + w * 0.8], [r + h, y + w * 0.5], [r + h, y - w * 0.5], [r - 0.004, y - w * 0.8]], mat, { seg: 72, rep: 6, bevel: 0 });

/** Thrust ring: closed on top, with a painted rim, an inner lip and a ring of bolts. */
function thrustRing(R, h, lip, accent, label, { bolts, size, rep = 4 }) {
  return merge(
    lathe([[0, 0], [R - 0.002, 0]], 'steel', { density: 0.18, bevel: 0, seg: 72 }),
    lathe([[R - 0.002, 0], [R, -0.002], [R, -h + 0.002], [R - 0.002, -h]], make.rim(accent, label), { seg: 72, rep, mirror: false, bevel: 0 }),
    lathe([[R - 0.002, -h], [R - lip, -h], [R - lip, -h * 0.45], [R - lip * 2.4, -h * 0.45]], 'white', { seg: 72, rep: 8, density: 0.8 }),
    boltRing(R - lip * 0.5, -h, bolts, size, { down: true }),
  );
}

// ── KX-1 Ember: gas-generator kerolox booster engine, 1.25 m ──
function ember() {
  const pivotY = -0.42, exitY = -1.6, ORANGE = [188, 78, 30];
  const c = { throat: 0.085, exit: 0.4, top: -0.36, bottom: exitY - pivotY, wall: 0.014, chamber: 0.15, neck: 0.12, barrel: 0.16 };
  const outer = bell({ ...c, throat: c.throat + c.wall, exit: c.exit + c.wall }), at = radiusOf(outer);

  const cone = [[0.5, -0.034], [0.47, -0.075], [0.18, -0.29], [0.155, -0.335]];
  const frame = merge(
    thrustRing(0.625, 0.075, 0.045, ORANGE, 'KX-1 EMBER', { bolts: 32, size: 0.0085 }),
    lathe(cone, 'grey', { rep: 4, seg: 64 }), lathe([[0.155, -0.335], [0.185, -0.336], [0.185, -0.358], [0.1, -0.36], [0, -0.36]], 'titanium', { rep: 2 }),
    radial(rib([0.485, -0.07], [0.2, -0.283], 0.036, 0.012, 'white'), 16, 11.25),
    boltRing(0.168, -0.358, 16, 0.006, { down: true }),
    // Clevis that holds the gimbal bearing.
    ...[-1, 1].map((s) => move(box([0.05, 0.075, 0.022], 'titanium'), [0, -0.39, s * 0.052])),
    place(disc(0.017, 0.15, 'polished'), { pos: [0, -0.405, 0], dir: [0, 0, 1] }), move(ball(0.04, 'polished'), [0, -0.405, 0]),
    // Propellant feeds coming through the thrust cone.
    pipe([[0.335, -0.14, 0], [0.335, -0.265, 0]], 0.05, 'steel', { ends: [0, 1] }),
    move(lathe([[0.05, 0.02], [0.078, 0.012], [0.078, -0.01], [0.05, -0.012]], 'white'), [0.335, -0.185, 0]),
    pipe([[-0.26, -0.13, 0.2], [-0.26, -0.3, 0.2]], 0.026, 'steel', { ends: [0, 1] }),
    // Actuator brackets.
    ...[135, 225].map((d) => turn(merge(...[-1, 1].map((s) => move(box([0.06, 0.07, 0.012], 'titanium'), [0.42, -0.105, s * 0.034]))), d)),
  );

  const X = 0.335, pump = (profile, mat, opt) => move(lathe(profile, mat, opt), [X, 0, 0]);
  const lox = volute([X, -0.055, 0], 0.062, 0.012, 0.031, 180, -1, { reach: 0.06 });
  const fuel = volute([X, -0.196, 0], 0.056, 0.011, 0.027, 180, 1, { reach: 0.045 });
  const manifoldY = -0.47, mr = at(manifoldY) + 0.02;
  const fuelIn = polar(mr + 0.012, 322, manifoldY);
  const turbopump = merge(
    pump([[0.05, 0.075], [0.056, 0.04], [0.056, 0.01], [0.074, -0.004], [0.088, -0.022], [0.092, -0.036], [0.092, -0.076], [0.08, -0.084], [0.066, -0.09]], 'cast'),
    pump([[0.066, -0.09], [0.066, -0.098], [0.084, -0.1], [0.084, -0.114], [0.06, -0.117], [0.06, -0.139], [0.082, -0.142], [0.082, -0.156], [0.07, -0.158]], 'steel'),
    pump([[0.07, -0.158], [0.08, -0.168], [0.086, -0.178], [0.086, -0.214], [0.076, -0.226], [0.064, -0.232], [0.064, -0.246]], 'cast'),
    pump([[0.064, -0.246], [0.09, -0.247], [0.09, -0.262], [0.07, -0.265]], make.accent(ORANGE)),
    pump([[0.07, -0.265], [0.082, -0.29], [0.082, -0.31], [0.07, -0.33], [0.058, -0.345], [0.058, -0.362]], 'inconel'),
    move(boltRing(0.076, -0.1, 14, 0.0045), [X, 0, 0]), move(boltRing(0.08, -0.247, 14, 0.0045), [X, 0, 0]),
    // Cooling webs between the two pumps.
    move(radial(move(box([0.02, 0.022, 0.004], 'cast', { bevel: 0.001 }), [0.068, -0.128, 0]), 12), [X, 0, 0]),
    move(torus(0.084, 0.024, 'burnt'), [X, -0.298, 0]),
    bellows([X, 0.148, 0], [X, 0.07, 0], 0.052), lox.mesh, fuel.mesh,
  );
  const exhaust = merge(
    move(joint(0.05, 'inconel'), [X, -0.372, 0]), bellows([X, -0.392, 0], [X, -0.44, 0], 0.046, 'inconel'),
    pipe([[X, -0.44, 0], [X + 0.012, -0.5, 0], [0.4, -0.66, 0], [0.445, -0.86, 0], [0.47, -0.995, 0]], 0.046, 'burnt', { bend: 4, welds: false, taper: (t) => 1 + 0.32 * Math.max(0, Math.min(1, (t - 0.12) / 0.1)) * (1 - Math.max(0, Math.min(1, (t - 0.5) / 0.1))) + 0.14 * Math.max(0, (t - 0.88) / 0.12) }),
    // Straps round the heat exchanger and brackets to the bell.
    ...[[0.375, -0.58], [0.408, -0.69]].map(([x, y]) => place(lathe([[0.06, 0.009], [0.066, 0.009], [0.066, -0.009], [0.06, -0.009]], 'steel', { rep: 2, bevel: 0.001 }), { pos: [x, y, 0], dir: [0.33, -1, 0] })),
    ...[-0.77, -0.92].map((y) => { const r0 = at(y), r1 = y === -0.77 ? 0.38 : 0.415; return merge(...[-1, 1].map((s) => move(box([r1 - r0 + 0.03, 0.012, 0.012], 'steel', { bevel: 0.002 }), [(r0 + r1) / 2, y, s * 0.022]))); }),
  );
  const gg = [0.36, -0.2, 0.17];
  const gasGenerator = merge(
    move(lathe([[0, 0.085], [0.018, 0.085], [0.02, 0.07], [0.034, 0.062], [0.036, 0.05], [0.05, 0.049], [0.05, 0.036], [0.038, 0.034], [0.038, -0.03], [0.034, -0.055], [0.022, -0.07]], 'inconel'), gg),
    move(boltRing(0.0435, 0.049, 10, 0.0035), gg),
    pipe([add(gg, [0, -0.065, 0]), add(gg, [0, -0.1, 0]), [X + 0.05, -0.3, 0.07]], 0.021, 'burnt', { ends: [1, 0] }),
    line([add(lox.end, [0.05, 0.02, 0.0]), [0.29, 0.0, 0.13], [0.35, -0.09, 0.17], add(gg, [0, 0.08, 0])], 0.009),
    line([[X, -0.17, 0.07], [X + 0.01, -0.165, 0.12], add(gg, [-0.036, 0.02, -0.012])], 0.008),
  );
  const loxTo = [0.095, -0.05, lox.end[2] * 0.72];
  const midFuel = [[0.225, -0.196, fuel.end[2]], [0.21, -0.23, -0.12], [fuelIn[0] + 0.012, -0.4, fuelIn[2] - 0.004], fuelIn];
  const powerhead = merge(
    // Gimbal block, injector dome and main flange.
    move(box([0.075, 0.05, 0.07], 'titanium', { bevel: 0.006 }), [0, 0, 0]),
    lathe([[0.03, -0.015], [0.055, -0.018], [0.07, -0.03], [0.105, -0.036], [0.135, -0.05], [0.152, -0.072]], 'cast', { crease: 40 }),
    lathe([[0.152, -0.072], [0.188, -0.073], [0.188, -0.09], [0.182, -0.092], [0.188, -0.094], [0.188, -0.11], [0.156, -0.112]], 'steel', { rep: 4 }),
    boltRing(0.175, -0.073, 24, 0.0055), boltRing(0.175, -0.11, 24, 0.0055, { down: true }),
    lathe(chamberProfile(c), 'inconel', { rep: 2, crease: 50, bevel: 0 }),
    ...[-0.145, -0.185, -0.225].map((y) => move(lathe([[0.15, 0.008], [0.162, 0.006], [0.162, -0.006], [0.15, -0.008]], 'steel', { rep: 4, bevel: 0.0015 }), [0, y, 0])),
    turbopump, exhaust, gasGenerator,
    pipe([lox.end, loxTo], 0.031, 'steel', { ends: [1, 0] }), valve([0.2, -0.0535, (lox.end[2] + loxTo[2]) / 2 + 0.002], [1, 0, 0.1], 0.03, [0, 0.25, 1]),
    pipe([fuel.end, ...midFuel], 0.027, 'steel', { ends: [1, 0] }), valve([(midFuel[1][0] + midFuel[2][0]) / 2, -0.33, (midFuel[1][2] + midFuel[2][2]) / 2], sub(midFuel[1], midFuel[2]), 0.026, [0.35, 0, -1]),
    move(torus(mr, 0.026, 'steel', { seg: 64 }), [0, manifoldY, 0]),
    // Fuel return dome lines, igniter line and purge plumbing.
    ...[70, 160, 250].map((d) => pipe([polar(0.176, d, -0.13), polar(0.2, d, -0.16), polar(0.2, d, -0.36), polar(mr, d, manifoldY)], 0.009, 'steel', { bend: 3 })),
    // Controller, its harness and the TEA-TEB bottles.
    turn(merge(move(avionics([0.15, 0.17, 0.07], make.equipment([178, 177, 171], 'KX-1 ECU')), [0.265, -0.19, 0]), ...[-0.13, -0.25].map((y) => move(box([0.09, 0.016, 0.03], 'dark'), [0.2, y, 0]))), 180),
    cable([[-0.265, -0.285, 0.04], [-0.25, -0.33, 0.06], [-0.2, -0.35, 0.09], [-0.11, -0.3, 0.17], [0.03, -0.2, 0.2], [0.17, -0.13, 0.18], [0.3, -0.13, 0.1]], 0.009),
    cable([[-0.265, -0.285, 0], [-0.24, -0.36, 0], [-0.15, -0.4, -0.02], [-0.11, -0.43, -0.06]], 0.007),
    cable([[-0.265, -0.285, -0.04], [-0.23, -0.35, -0.08], [-0.1, -0.33, -0.18], [0.06, -0.27, -0.2], [0.2, -0.29, -0.17]], 0.008),
    ...[84, 98].map((d) => merge(move(bottle(0.03, 0.12, make.accent([64, 118, 70])), polar(0.235, d, -0.2)), line([polar(0.235, d, -0.13), polar(0.235, d, -0.1), polar(0.19, d, -0.06), polar(0.12, d, -0.045)], 0.005))),
    turn(move(box([0.07, 0.02, 0.11], 'dark'), [0.195, -0.22, 0]), 91),
    line([[-0.26, -0.0, 0.2], [-0.26, 0.03, 0.2]], 0.02), bellows([-0.26, 0.11, 0.2], [-0.26, 0.05, 0.2], 0.026),
    pipe([[-0.26, 0.05, 0.2], [-0.26, -0.03, 0.2], [-0.14, -0.05, 0.11]], 0.02, 'steel', { ends: [0, 1] }),
  );

  const lines = [38, 52, 205, 292].flatMap((d, k) => {
    const pts = hug(outer, d, [-0.5, -0.62, -0.76, -0.9, k % 2 ? -1.02 : -1.14], 0.017);
    return [cable(pts, k % 2 ? 0.0055 : 0.0075, 'steel'), ...pts.slice(1).map((p, j) => clamp(p, sub(pts[j], p), 0.007))];
  });
  const nozzle = merge(
    lathe(outer, make.tubeWall({ tubes: 208 }), { seg: 72, rep: 4, crease: 60, bevel: 0 }),
    ...[-0.56, -0.68, -0.8, -0.92, -1.04].map((y) => hoop(at(y), y, 0.018, 0.013)),
    move(torus(c.exit + c.wall - 0.002, 0.014, 'steel', { seg: 72 }), [0, c.bottom + 0.016, 0]), hoop(at(-1.13), -1.13, 0.014, 0.009),
    ...lines, hotSide(c, { tubes: 208 }),
  );
  return assemble({
    name: 'kx1-ember', frame, powerhead, nozzle, pivotY, exitY, size: 0.625, rimHeight: 0.075, fairingBottom: -1.65,
    actuators: [135, 225].map((d) => ({ from: polar(0.42, d, -0.12), to: polar(0.185, d, -0.86), r: 0.021 })),
    hull: { frame: [[0, 0], [0.625, 0], [0.625, -0.075], [0.3, -0.4], [0, -0.4]], nozzle: [[0, -0.42], [0.3, -0.42], [0.41, -1.3], [0.414, -1.6], [0, -1.6]] },
    hot: [1, 0.36, 0.08],
  });
}

// ── KX-2 Aurora: expander-cycle hydrolox vacuum engine, 1.25 m ──
function aurora() {
  const pivotY = -0.34, exitY = -1.72, TEAL = [38, 116, 142];
  const c = { throat: 0.055, exit: 0.545, top: -0.3, bottom: exitY - pivotY, wall: 0.008, chamber: 0.1, neck: 0.09, barrel: 0.13, startAngle: 38, endAngle: 10 };
  const outer = bell({ ...c, throat: c.throat + c.wall, exit: c.exit + c.wall }), at = radiusOf(outer), splitY = -0.66;

  const box1 = make.equipment([176, 176, 170], 'KX-2 ECU'), box2 = make.equipment(TEAL, 'TVC');
  const frame = merge(
    thrustRing(0.625, 0.055, 0.036, TEAL, 'KX-2 AURORA', { bolts: 32, size: 0.007 }),
    lathe([[0.54, -0.024], [0.44, -0.062], [0.3, -0.092], [0.15, -0.105], [0, -0.11]], 'gold', { rep: 2, crease: 60, bevel: 0 }),
    radial(move(box([0.17, 0.02, 0.012], 'titanium'), [0.5, -0.05, 0]), 12, 15),
    ...Array.from({ length: 6 }, (_, k) => strut(polar(0.52, k * 60 + (k % 2 ? 14 : -14), -0.06), polar(0.075, Math.round(k / 2) * 120, -0.262), 0.0135, 'carbonTube')),
    lathe([[0.04, -0.235], [0.075, -0.238], [0.098, -0.25], [0.098, -0.276], [0.07, -0.284], [0, -0.284]], 'titanium'),
    boltRing(0.083, -0.28, 12, 0.005, { down: true }),
    ...[-1, 1].map((s) => move(box([0.036, 0.05, 0.016], 'titanium'), [0, -0.305, s * 0.038])), place(disc(0.012, 0.11, 'polished'), { pos: [0, -0.32, 0], dir: [0, 0, 1] }), move(ball(0.03, 'polished'), [0, -0.32, 0]),
    // Helium bottles in their cradles, avionics, and the wiring between them.
    ...[32, 212].map((d) => turn(merge(
      place(ball(0.105, 'carbonTube', { seg: 36 }), { pos: [0.425, -0.185, 0], dir: [0, 0, 1] }),
      place(lathe([[0.02, 0.125], [0.026, 0.125], [0.026, 0.1], [0.04, 0.094]], 'steel'), { pos: [0.425, -0.185, 0], dir: [0, 0, 1] }),
      ...[-0.035, 0.035].map((z) => move(place(lathe([[0.1, 0.007], [0.106, 0.007], [0.106, -0.007], [0.1, -0.007]], 'titanium', { rep: 2, bevel: 0.001 }), { dir: [0, 0, 1] }), [0.425, -0.185, z])),
      line([[0.425, -0.185, 0.125], [0.425, -0.185, 0.17], [0.34, -0.15, 0.2], [0.2, -0.13, 0.18]], 0.006),
    ), d)),
    turn(merge(move(avionics([0.2, 0.1, 0.13], box1), [0.42, -0.125, 0])), 122), turn(move(avionics([0.17, 0.085, 0.12], box2), [0.42, -0.12, 0]), 302),
    cable([polar(0.42, 118, -0.185), polar(0.4, 130, -0.21), polar(0.34, 155, -0.15), polar(0.33, 180, -0.08)], 0.008),
    cable([polar(0.42, 298, -0.17), polar(0.38, 315, -0.2), polar(0.33, 335, -0.14), polar(0.33, 0, -0.08)], 0.008),
  );

  const flangeY = -0.082, manifoldY = -0.45, mr = at(manifoldY) + 0.014;
  // Two-stage hydrogen pump on one side, oxygen pump on the other, geared together.
  const H = polar(0.205, 0, 0), O = polar(0.19, 180, 0);
  const h1 = volute([H[0], -0.075, 0], 0.04, 0.008, 0.019, 90, 1, { reach: 0.03 }), h2 = volute([H[0], -0.16, 0], 0.04, 0.008, 0.018, 270, -1, { reach: 0.03 }), o1 = volute([O[0], -0.13, 0], 0.036, 0.008, 0.018, 270, 1, { reach: 0.03 });
  const h2To = polar(mr + 0.006, 318, manifoldY), turbineIn = [H[0] + 0.045, -0.235, 0.02];
  const powerhead = merge(
    move(box([0.052, 0.04, 0.05], 'titanium', { bevel: 0.005 }), [0, 0, 0]),
    lathe([[0.022, -0.012], [0.04, -0.016], [0.05, -0.03], [0.08, -0.04], [0.098, -0.06]], 'cast', { crease: 40 }),
    lathe([[0.098, -0.06], [0.124, -0.061], [0.124, -0.075], [0.12, -0.0765], [0.124, -0.078], [0.124, -0.092], [0.104, -0.094]], 'steel', { rep: 4 }),
    boltRing(0.114, -0.061, 18, 0.004), boltRing(0.114, -0.092, 18, 0.004, { down: true }),
    lathe(chamberProfile(c), 'copper', { rep: 2, crease: 50, bevel: 0 }),
    move(torus(0.112, 0.014, 'steel'), [0, -0.125, 0]),
    // Hydrogen side.
    move(lathe([[0.034, 0.03], [0.034, 0], [0.05, -0.012], [0.06, -0.03], [0.06, -0.095], [0.048, -0.102], [0.048, -0.116], [0.064, -0.118], [0.064, -0.128], [0.058, -0.13], [0.06, -0.19], [0.05, -0.2]], 'cast'), H),
    move(lathe([[0.05, -0.2], [0.07, -0.202], [0.07, -0.215], [0.056, -0.218], [0.06, -0.245], [0.044, -0.27], [0.02, -0.28], [0, -0.28]], 'inconel'), H),
    move(boltRing(0.057, -0.118, 12, 0.0032), H), move(boltRing(0.063, -0.202, 12, 0.0032), H), h1.mesh, h2.mesh,
    pipe([h1.end, add(h1.end, [0, 0, 0.05]), [H[0] + 0.075, -0.075, 0.09], [H[0] + 0.085, -0.13, 0.05], [H[0] + 0.05, -0.16, 0.02]], 0.017, 'silver', { bend: 2 }),
    // Oxygen side.
    move(lathe([[0.03, 0.02], [0.03, -0.03], [0.044, -0.045], [0.054, -0.065], [0.054, -0.15], [0.044, -0.158], [0.044, -0.175], [0.06, -0.177], [0.06, -0.19], [0.036, -0.2], [0.03, -0.215], [0, -0.215]], 'cast'), O),
    move(boltRing(0.053, -0.177, 10, 0.0032), O), o1.mesh,
    move(box([0.1, 0.05, 0.07], 'cast', { bevel: 0.01 }), [0.135, -0.215, 0.02]),
    // Inlets from the tank, wrapped in insulation.
    pipe([[H[0], 0.03, 0], [H[0], 0.09, 0], [H[0] + 0.045, 0.175, 0.03]], 0.034, 'gold', { ends: [1, 0] }), pipe([[O[0], 0.02, 0], [O[0], 0.09, 0], [O[0] - 0.045, 0.175, -0.03]], 0.028, 'gold', { ends: [1, 0] }),
    pipe([o1.end, add(o1.end, [0, 0, -0.03]), [-0.1, -0.05, -0.12], [-0.05, -0.036, -0.045]], 0.017, 'steel', { ends: [1, 0] }), valve([-0.115, -0.066, -0.108], [0.35, 0.18, -0.12], 0.016, [-0.3, 0.2, -1]),
    // Coolant into the jacket, and warm gas back up to the turbine.
    pipe([h2.end, add(h2.end, [0, -0.01, -0.03]), polar(0.24, 318, -0.27), polar(mr + 0.045, 318, -0.4), h2To], 0.017, 'steel', { ends: [1, 0] }), valve(polar(0.242, 318, -0.31), [0.05, 1, 0], 0.016, polar(1, 330, 0)),
    pipe([polar(0.112, 60, -0.125), polar(0.17, 55, -0.135), polar(0.235, 40, -0.2), turbineIn], 0.019, 'inconel'),
    pipe([[H[0], -0.27, 0], [H[0], -0.305, 0.01], [0.13, -0.33, 0.09], polar(0.12, 80, -0.29), polar(0.13, 100, -0.13), polar(0.085, 100, -0.045)], 0.018, 'inconel', { bend: 2 }),
    move(torus(mr, 0.019, 'steel', { seg: 64 }), [0, manifoldY, 0]),
    turn(merge(move(avionics([0.09, 0.09, 0.045], make.equipment([64, 66, 70], 'IGN'), { plugs: 2 }), [0.165, -0.19, 0]), move(box([0.07, 0.014, 0.03], 'dark'), [0.12, -0.17, 0])), 250),
    cable([polar(0.165, 250, -0.24), polar(0.17, 240, -0.28), polar(0.14, 200, -0.27), polar(0.19, 185, -0.22)], 0.006), cable([polar(0.165, 256, -0.24), polar(0.18, 275, -0.28), polar(0.2, 300, -0.25), polar(0.2, 340, -0.2)], 0.006),
    line([polar(0.165, 262, -0.14), polar(0.15, 262, -0.08), polar(0.09, 262, -0.05)], 0.005), line([polar(0.12, 130, -0.1), polar(0.155, 130, -0.14), polar(0.14, 130, -0.3), polar(mr, 130, manifoldY)], 0.006),
  );
  const nozzle = merge(
    lathe(slice(outer, c.top, splitY), make.tubeWall({ tubes: 180, base: [132, 128, 122], hot: 0.6, reach: 0.7 }), { seg: 72, rep: 4, crease: 60, bevel: 0 }),
    ...[-0.52, -0.59].map((y) => hoop(at(y), y, 0.011, 0.007)),
    // Bolted joint between the cooled section and the carbon extension.
    lathe([[at(splitY + 0.02), splitY + 0.02], [at(splitY) + 0.026, splitY + 0.012], [at(splitY) + 0.026, splitY + 0.001], [at(splitY) + 0.02, splitY], [at(splitY) + 0.026, splitY - 0.001], [at(splitY) + 0.026, splitY - 0.012], [at(splitY - 0.02), splitY - 0.02]], 'titanium', { rep: 4, seg: 72, bevel: 0.002 }),
    boltRing(at(splitY) + 0.017, splitY + 0.0125, 40, 0.004), boltRing(at(splitY) + 0.017, splitY - 0.0125, 40, 0.004, { down: true }),
    lathe(slice(outer, splitY, c.bottom), 'extension', { seg: 72, rep: 4, crease: 60, bevel: 0 }),
    ...[-0.86, -1.08, -1.27].map((y) => hoop(at(y), y, 0.016, 0.006, 'extension')), hoop(at(-1.366), -1.366, 0.014, 0.009, 'extension'),
    ...[20, 140, 260].flatMap((d) => { const pts = hug(outer, d, [-0.47, -0.55, -0.61, -0.648], 0.016); return [cable(pts, 0.005, 'steel')]; }),
    hotSide(c, { tubes: 180, split: splitY, lip: 'extension' }),
  );
  return assemble({
    name: 'kx2-aurora', frame, powerhead, nozzle, pivotY, exitY, size: 0.625, rimHeight: 0.055, fairingBottom: -1.77,
    actuators: [75, 255].map((d) => ({ from: polar(0.38, d, -0.105), to: polar(0.185, d, -0.79), r: 0.0165 })),
    hull: { frame: [[0, 0], [0.625, 0], [0.625, -0.055], [0.5, -0.28], [0, -0.34]], nozzle: [[0, -0.36], [0.24, -0.36], [0.4, -1.1], [0.554, -1.72], [0, -1.72]] },
    // Radiatively cooled, so it glows a dull red.
    hot: [0.55, 0.11, 0.02], shininess: 0.25,
  });
}

// ── KX-3 Tempest: full-flow staged-combustion methalox engine, 2.5 m ──
function tempest() {
  const pivotY = -0.75, exitY = -2.95, VIOLET = [82, 62, 148];
  const c = { throat: 0.2, exit: 0.88, top: -0.68, bottom: exitY - pivotY, wall: 0.026, chamber: 0.32, neck: 0.22, barrel: 0.26, startAngle: 33 };
  const outer = bell({ ...c, throat: c.throat + c.wall, exit: c.exit + c.wall }), at = radiusOf(outer);

  const frame = merge(
    thrustRing(1.25, 0.12, 0.075, VIOLET, 'KX-3 TEMPEST', { bolts: 48, size: 0.013 }),
    lathe([[1.07, -0.054], [1.0, -0.13], [0.4, -0.5], [0.34, -0.585]], 'grey', { rep: 8, seg: 72, bevel: 0.006 }), lathe([[0.34, -0.585], [0.39, -0.587], [0.39, -0.625], [0.2, -0.63], [0, -0.63]], 'titanium', { rep: 2 }),
    radial(rib([1.03, -0.118], [0.43, -0.488], 0.07, 0.022, 'white'), 20, 9), boltRing(0.365, -0.625, 24, 0.01, { down: true }),
    move(lathe([[0.7, 0.03], [0.72, 0.012], [0.7, -0.006]], 'white', { rep: 8 }), [0, -0.33, 0]),
    ...[-1, 1].map((s) => move(box([0.12, 0.14, 0.045], 'titanium', { bevel: 0.008 }), [0, -0.69, s * 0.115])),
    place(disc(0.036, 0.33, 'polished'), { pos: [0, -0.72, 0], dir: [0, 0, 1] }), move(ball(0.088, 'polished'), [0, -0.72, 0]),
    ...[65, 115, 245, 295].map((d) => turn(merge(...[-1, 1].map((s) => move(box([0.12, 0.13, 0.022], 'titanium'), [0.92, -0.17, s * 0.062]))), d)),
    // Main propellant feeds.
    ...[0, 180].map((d) => turn(pipe([[0.62, -0.3, 0], [0.62, -0.42, 0]], 0.115, 'steel', { ends: [0, 1] }), d)),
    ...[90, 270].map((d) => turn(move(avionics([0.34, 0.17, 0.16], make.equipment(d === 90 ? [178, 177, 172] : [70, 72, 78], d === 90 ? 'KX-3 ECU' : 'TVC'), { plugs: 5 }), [0.84, -0.33, 0]), d)),
  );

  const loopY = -1.6, mr = at(loopY) + 0.045, upperY = -0.93;
  // One powerhead per propellant, either side of the chamber: preburner on top, turbine, then pumps.
  const side = (deg, accent, label) => {
    const X = 0.6, c0 = (y) => [X, y, 0];
    const main = volute(c0(-0.24), 0.135, 0.028, 0.072, 270, 1, { reach: 0.1 }), boost = volute(c0(-0.47), 0.105, 0.022, 0.05, 90, 1, { reach: 0.08 });
    const down = polar(mr, 304, loopY);
    return turn(merge(
      bellows(c0(0.315), c0(0.23), 0.115),
      move(lathe([[0.112, 0.235], [0.15, 0.225], [0.172, 0.2], [0.178, 0.17]], 'inconel'), c0(0)),
      move(lathe([[0.178, 0.17], [0.222, 0.168], [0.222, 0.142], [0.216, 0.139], [0.222, 0.136], [0.222, 0.11], [0.18, 0.106]], 'steel', { rep: 2 }), c0(0)),
      move(boltRing(0.203, 0.168, 20, 0.0095), c0(0)), move(boltRing(0.203, 0.11, 20, 0.0095, { down: true }), c0(0)),
      move(lathe([[0.18, 0.106], [0.17, 0.08], [0.17, 0.0], [0.19, -0.03], [0.19, -0.09], [0.165, -0.115]], 'burnt', { crease: 45 }), c0(0)),
      move(torus(0.18, 0.045, 'inconel'), c0(0.035)),
      move(lathe([[0.165, -0.115], [0.21, -0.118], [0.21, -0.148], [0.17, -0.152]], accent, { rep: 2 }), c0(0)), move(boltRing(0.19, -0.118, 18, 0.0085), c0(0)),
      move(lathe([[0.17, -0.152], [0.185, -0.175], [0.19, -0.2], [0.19, -0.28], [0.17, -0.315], [0.14, -0.33]], 'cast', { crease: 45 }), c0(0)), main.mesh,
      move(lathe([[0.14, -0.33], [0.18, -0.333], [0.18, -0.36], [0.135, -0.365], [0.135, -0.405], [0.175, -0.409], [0.175, -0.43], [0.15, -0.434]], 'steel', { rep: 2 }), c0(0)), move(boltRing(0.162, -0.333, 16, 0.008), c0(0)),
      move(radial(move(box([0.045, 0.045, 0.009], 'cast', { bevel: 0.002 }), [0.155, -0.385, 0]), 14), c0(0)),
      move(lathe([[0.15, -0.434], [0.155, -0.51], [0.135, -0.54], [0.085, -0.57], [0.07, -0.6], [0.07, -0.63], [0, -0.632]], 'cast', { crease: 45 }), c0(0)), boost.mesh, move(boltRing(0.05, -0.631, 8, 0.0075, { down: true }), c0(0)),
      // Hot-gas duct into the chamber head.
      pipe([[0.46, -0.06, 0], [0.24, -0.06, 0]], 0.1, 'burnt', { ends: [1, 0], joints: 'inconel', welds: false }),
      // High-pressure fuel or oxidiser down to the cooling loop.
      pipe([main.end, add(main.end, [0, 0, -0.1]), polar(0.6, 318, -0.52), polar(0.5, 312, -0.98), polar(at(-1.3) + 0.1, 306, -1.3), polar(mr + 0.008, 304, loopY + 0.1), down], 0.058, 'steel', { ends: [1, 0], bend: 2.2 }),
      valve(polar(0.55, 315, -0.75), sub(polar(0.6, 318, -0.52), polar(0.5, 312, -0.98)), 0.055, polar(1, 330, 0.1), { motor: label ? 'charcoal' : 'grey' }),
      pipe([boost.end, add(boost.end, [0, 0, 0.07]), polar(0.5, 46, -0.42), polar(0.42, 52, -0.24), polar(0.3, 52, -0.18)], 0.042, 'steel', { ends: [1, 0], bend: 2 }),
      // Preburner feed, igniter and drain lines.
      pipe([add(c0(-0.24), [0.17, 0, 0.08]), [X + 0.25, -0.2, 0.12], [X + 0.265, 0.02, 0.12], [X + 0.18, 0.035, 0.07]], 0.03, 'steel', { bend: 2 }),
      valve([X + 0.26, -0.09, 0.12], [0, 1, 0], 0.028, [1, 0, 0.3]),
      pipe([[X + 0.15, -0.5, -0.03], [X + 0.225, -0.47, -0.05], [X + 0.24, -0.1, -0.07], [X + 0.13, 0.19, -0.04]], 0.019, 'copper', { bend: 3 }),
      line([[X + 0.05, 0.215, 0.14], [X + 0.06, 0.24, 0.2], [X - 0.1, 0.1, 0.3], [X - 0.16, -0.14, 0.32], [0.33, -0.15, 0.2]], 0.011),
      line([[X - 0.05, -0.57, 0.08], [X - 0.1, -0.68, 0.13], polar(at(-1.05) + 0.03, 16, -1.05), polar(at(-1.3) + 0.03, 16, -1.3)], 0.012, 'steel'),
      cable([[X + 0.17, -0.38, 0.06], [X + 0.21, -0.42, 0.13], [X + 0.05, -0.33, 0.27], [0.45, -0.26, 0.36], [0.24, -0.3, 0.46]], 0.014),
      cable([[X + 0.16, -0.36, -0.08], [X + 0.12, -0.38, -0.19], [0.5, -0.36, -0.28], [0.3, -0.36, -0.36], [0.16, -0.36, -0.42]], 0.012),
    ), deg);
  };
  const powerhead = merge(
    move(box([0.16, 0.1, 0.17], 'titanium', { bevel: 0.012 }), [0, 0, 0]),
    lathe([[0.07, -0.03], [0.12, -0.04], [0.15, -0.06], [0.24, -0.075], [0.3, -0.11], [0.325, -0.165]], 'cast', { crease: 45 }),
    lathe([[0.325, -0.165], [0.4, -0.167], [0.4, -0.2], [0.392, -0.203], [0.4, -0.206], [0.4, -0.24], [0.335, -0.244]], 'steel', { rep: 4 }),
    boltRing(0.372, -0.167, 32, 0.012), boltRing(0.372, -0.24, 32, 0.012, { down: true }),
    lathe(chamberProfile(c), 'inconel', { rep: 2, crease: 50, bevel: 0 }),
    ...[-0.3, -0.36, -0.42].map((y) => move(lathe([[0.32, 0.014], [0.342, 0.01], [0.342, -0.01], [0.32, -0.014]], 'steel', { rep: 4, bevel: 0.003 }), [0, y, 0])),
    side(0, make.accent(VIOLET), true), side(180, make.accent([170, 170, 166]), false),
    move(torus(mr, 0.052, 'steel', { seg: 72 }), [0, loopY, 0]), move(torus(at(upperY) + 0.022, 0.034, 'steel', { seg: 72 }), [0, upperY, 0]),
    // Return risers between the two manifolds and the injector.
    ...[80, 100, 260, 280].map((d) => pipe([polar(at(upperY) + 0.03, d, upperY), polar(at(upperY) + 0.1, d, upperY + 0.06), polar(0.385, d, -0.55), polar(0.385, d, -0.3), polar(0.33, d, -0.27)], 0.021, 'steel', { bend: 2.4 })),
    ...[90, 270].map((d) => turn(merge(move(avionics([0.2, 0.2, 0.08], make.equipment([64, 66, 72], d === 90 ? 'IGN' : 'VLV'), { plugs: 3 }), [0.5, -0.38, 0]), move(box([0.13, 0.025, 0.09], 'dark'), [0.42, -0.32, 0]), move(box([0.13, 0.025, 0.09], 'dark'), [0.42, -0.44, 0])), d)),
    ...[84, 96, 264, 276].map((d) => cable([polar(0.5, d, -0.49), polar(0.51, d, -0.56), polar(0.44, d, -0.7), polar(at(-0.9) + 0.06, d, -0.86)], 0.011)),
  );
  const nozzle = merge(
    lathe(outer, make.channelWall({ welds: [0.9, 0.66, 0.4, 0.16] }), { seg: 72, rep: 4, crease: 60, bevel: 0 }),
    ...[-1.16, -1.38].map((y) => hoop(at(y), y, 0.026, 0.018)), hoop(at(-1.86), -1.86, 0.03, 0.02), hoop(at(-2.04), -2.04, 0.02, 0.014),
    lathe([[c.exit + c.wall - 0.008, c.bottom + 0.06], [c.exit + c.wall + 0.016, c.bottom + 0.045], [c.exit + c.wall + 0.016, c.bottom + 0.006], [c.exit + c.wall - 0.002, c.bottom]], 'steel', { seg: 72, rep: 6 }),
    // Stand-offs that carry the manifold load into the wall.
    radial(move(box([0.06, 0.05, 0.016], 'steel', { bevel: 0.003 }), [mr - 0.03, loopY - 0.055, 0]), 24, 7.5),
    ...[30, 150, 210, 330].flatMap((d) => { const pts = hug(outer, d, [-1.68, -1.8, -1.95, -2.1], 0.024); return [cable(pts, 0.011, 'steel'), ...pts.slice(1).map((p, j) => clamp(p, sub(pts[j], p), 0.012))]; }),
    hotSide(c, {}),
  );
  return assemble({
    name: 'kx3-tempest', frame, powerhead, nozzle, pivotY, exitY, size: 1.25, rimHeight: 0.12, fairingBottom: -3.04,
    actuators: [65, 115, 245, 295].map((d) => ({ from: polar(0.92, d, -0.2), to: polar(0.46, d, -1.72), r: 0.04 })),
    hull: { frame: [[0, 0], [1.25, 0], [1.25, -0.12], [0.8, -0.7], [0, -0.75]], nozzle: [[0, -0.76], [0.84, -0.76], [0.86, -2.2], [0.906, -2.95], [0, -2.95]] },
    hot: [1, 0.42, 0.14],
  });
}

// ── KX-B1 Bonfire: segmented solid rocket booster, 1.25 m ──
function bonfire() {
  const R = 0.625, TOP = 4.1, pivotY = -3.42, exitY = -4.3, AMBER = [206, 134, 32], BLACK = [40, 41, 44];
  const c = { throat: 0.14, exit: 0.4, top: -0.06, bottom: exitY - pivotY, wall: 0.03, startAngle: 30, endAngle: 13 };
  const outer = bell({ ...c, throat: c.throat + c.wall, exit: c.exit + c.wall }), at = radiusOf(outer);
  const skirtTop = -3.02, skirtBottom = -4.06, flare = (y) => R + 0.012 + 0.15 * Math.max(0, (skirtTop - 0.12 - y) / (skirtTop - 0.12 - skirtBottom)) ** 1.15;

  // Four motor segments between the forward skirt and the aft skirt, joined by pinned clevises.
  const caseTop = 3.46, tall = (caseTop - skirtTop) / 4, jointHalf = 0.05;
  const segment = (k, options) => turn(lathe([[R, caseTop - k * tall - jointHalf], [R, caseTop - (k + 1) * tall + jointHalf]], make.casing(options), { seg: 72, rep: 2, mirror: false, bevel: 0 }), 90 * (k % 2) + 45);
  const fieldJoint = (y) => merge(
    lathe([[R, y + jointHalf], [R + 0.008, y + jointHalf - 0.006], [R + 0.008, y + 0.016], [R + 0.017, y + 0.012], [R + 0.017, y - 0.03], [R + 0.008, y - 0.036], [R + 0.008, y - jointHalf + 0.004], [R, y - jointHalf]], 'grey', { seg: 72, rep: 12, bevel: 0 }),
    radial(place(lathe([[0, 0.006], [0.0085, 0.006], [0.0085, 0]], 'fastener', { seg: 8, bevel: 0 }), { pos: [R + 0.016, y - 0.009, 0], dir: [1, 0, 0] }), 48),
  );
  const joints = [0, 1, 2, 3, 4].map((k) => caseTop - k * tall);

  // Small solid motors that push the spent booster clear.
  const kicker = (len) => merge(
    lathe([[0, 0.02], [0.024, 0.012], [0.034, -0.006], [0.034, -len], [0.026, -len - 0.014], [0.016, -len - 0.024]], 'white', { crease: 45, bevel: 0.001 }),
    lathe([[0.016, -len - 0.02], [0.02, -len - 0.034], [0.032, -len - 0.064], [0.028, -len - 0.064], [0.012, -len - 0.026], [0, -len - 0.026]], 'dark', { bevel: 0 }),
    ...[-0.2, -0.8].map((t) => move(lathe([[0.034, 0.007], [0.038, 0.007], [0.038, -0.007], [0.034, -0.007]], 'steel', { rep: 2, bevel: 0 }), [0, len * t, 0])),
  );
  const forward = merge(
    // Forward skirt: open on top, with the igniter boss in the middle of the dome.
    lathe([[0, TOP - 0.13], [0.13, TOP - 0.135]], 'steel', { bevel: 0 }),
    lathe([[0.13, TOP - 0.135], [0.3, TOP - 0.165], [0.47, TOP - 0.24], [0.575, TOP - 0.34]], 'cork', { rep: 2, crease: 60, bevel: 0 }),
    lathe([[0.575, TOP - 0.34], [0.575, TOP - 0.03], [0.56, TOP - 0.03], [0.56, TOP], [R - 0.003, TOP]], 'white', { seg: 72, rep: 8, density: 0.7 }),
    lathe([[0, TOP - 0.06], [0.05, TOP - 0.06], [0.05, TOP - 0.1], [0.11, TOP - 0.105], [0.11, TOP - 0.135]], 'titanium', { rep: 2 }), boltRing(0.085, TOP - 0.104, 12, 0.0065),
    boltRing(0.59, TOP, 32, 0.0075),
    lathe([[R - 0.003, TOP], [R, TOP - 0.003], [R, TOP - 0.11], [R - 0.003, TOP - 0.113]], make.rim(AMBER, 'KX-B1 BONFIRE'), { seg: 72, rep: 4, mirror: false, bevel: 0 }),
    lathe([[R - 0.003, TOP - 0.113], [R - 0.003, TOP - 0.12]], 'dark', { seg: 72, rep: 4, bevel: 0 }),
    lathe([[R, TOP - 0.12], [R, caseTop + jointHalf]], make.accent(BLACK), { seg: 72, rep: 4, bevel: 0 }),
    radial(move(box([0.018, 0.36, 0.03], make.accent(BLACK), { bevel: 0.004 }), [R + 0.004, 3.75, 0]), 24, 7.5),
    // Paired separation motors under a fairing.
    ...[45, 135, 225, 315].map((d) => turn(merge(
      ...[-1, 1].map((s) => place(kicker(0.2), { pos: [R + 0.034, 3.86, s * 0.042], dir: [-0.16, 1, 0] })),
      move(box([0.03, 0.06, 0.17], 'titanium', { bevel: 0.006 }), [R + 0.012, 3.76, 0]),
    ), d)),
  );

  // Cable tunnel up one side, with a cover plate per bay.
  const bays = 13, bay = (3.7 - skirtTop) / bays;
  const tunnel = merge(
    ...Array.from({ length: bays }, (_, k) => move(box([0.052, bay - 0.012, 0.115], k % 4 === 1 ? make.accent(AMBER) : 'white', { bevel: 0.012 }), [R + 0.026, 3.7 - (k + 0.5) * bay, 0])),
    ...Array.from({ length: bays + 1 }, (_, k) => move(box([0.04, 0.03, 0.13], 'dark', { bevel: 0.004 }), [R + 0.016, 3.7 - k * bay, 0])),
    move(box([0.075, 0.09, 0.14], 'grey', { bevel: 0.02 }), [R + 0.024, 3.73, 0]),
    ...[-1, 1].map((s) => cable([[R + 0.03, skirtTop + 0.02, s * 0.03], [R + 0.05, skirtTop - 0.07, s * 0.04], [flare(-3.25) + 0.012, -3.25, s * 0.08], [flare(-3.42) + 0.006, -3.42, s * 0.17], [flare(-3.55) - 0.03, -3.55, s * 0.225]], 0.012)),
  );

  // Ring that carries the lower strut loads.
  const ringY = -2.55, strutRing = merge(
    lathe([[R, ringY + 0.06], [R + 0.032, ringY + 0.05], [R + 0.032, ringY + 0.036], [R + 0.012, ringY + 0.03], [R + 0.012, ringY - 0.03], [R + 0.032, ringY - 0.036], [R + 0.032, ringY - 0.05], [R, ringY - 0.06]], 'grey', { seg: 72, rep: 8, bevel: 0 }),
    radial(move(box([0.022, 0.066, 0.008], 'grey', { bevel: 0.001 }), [R + 0.019, ringY, 0]), 36, 5),
    ...[150, 210].map((d) => turn(merge(move(avionics([0.17, 0.12, 0.06], make.equipment([178, 177, 171], 'IEA')), [R + 0.055, ringY, 0])), d)),
  );

  const skirtWall = [0, 0.12, 0.3, 0.5, 0.7, 0.86, 0.97].map((t) => skirtTop - t * (skirtTop - skirtBottom)).map((y) => [flare(y), y]);
  const inside = 0.022, post = turn(merge(
    move(box([0.075, 0.2, 0.15], 'grey', { bevel: 0.012 }), [flare(-3.95) + 0.012, -3.95, 0]),
    move(box([0.12, 0.035, 0.19], 'steel', { bevel: 0.006 }), [flare(-4.04) + 0.012, -4.045, 0]),
    ...[-1, 1].map((s) => place(box([0.05, 0.42, 0.014], 'grey', { bevel: 0.003 }), { pos: [flare(-3.68) + 0.014, -3.68, s * 0.06], dir: [-0.16, 1, 0] })),
    move(boltRing(0.036, 0, 4, 0.009, { offset: 45 }), [flare(-4.04) + 0.03, -4.027, 0]),
  ), 0);
  const skirt = merge(
    lathe(skirtWall.slice(0, 2), 'grey', { seg: 72, rep: 4, bevel: 0 }),
    lathe(skirtWall.slice(1), 'white', { seg: 72, rep: 4, crease: 60, bevel: 0 }),
    lathe([[flare(-4.03), -4.0285], [flare(-4.03) + 0.018, -4.032], [flare(-4.06) + 0.016, skirtBottom], [flare(-4.06) - 0.03, skirtBottom]], make.accent(AMBER), { seg: 72, rep: 8, bevel: 0.003 }),
    lathe([[flare(-4.06) - 0.03, skirtBottom], [flare(-3.8) - inside, -3.8], [flare(-3.5) - inside, -3.5], [R - 0.02, -3.2]], 'cork', { seg: 72, rep: 4, crease: 60, bevel: 0, density: 0.7 }),
    lathe([[R - 0.02, -3.2], [0.5, -3.26], [0.3, -3.3]], 'dark', { seg: 48, rep: 4, bevel: 0 }),
    // Stiffening frames inside, as seen from below.
    ...[-3.62, -3.86].map((y) => lathe([[flare(y) - inside, y - 0.012], [flare(y) - inside - 0.035, y - 0.012], [flare(y) - inside - 0.035, y + 0.012], [flare(y) - inside, y + 0.012]], 'grey', { seg: 72, rep: 8, bevel: 0 })),
    ...[45, 135, 225, 315].map((d) => turn(post, d)),
    // Aft separation motors, and the hydraulic power units that swing the nozzle.
    ...[75, 105].map((d) => turn(place(kicker(0.26), { pos: [flare(-3.3) + 0.05, -3.27, 0], dir: [-0.12, 1, 0] }), d)),
    turn(move(box([0.05, 0.05, 0.42], 'titanium', { bevel: 0.008 }), [flare(-3.42) + 0.012, -3.42, 0]), 90),
    ...[20, 340].map((d) => turn(move(box([0.03, 0.2, 0.15], make.equipment([178, 177, 171], 'HPU'), { bevel: 0.006 }), [flare(-3.62) + 0.004, -3.62, 0]), d)),
    ...[172, 188].map((d) => merge(move(bottle(0.05, 0.12, 'gold'), polar(0.53, d, -3.48)), line([polar(0.53, d, -3.56), polar(0.55, d, -3.7), polar(0.53, d + 25, -3.74), polar(0.5, d + 40, -3.6)], 0.008))),
  );

  const boot = Array.from({ length: 22 }, (_, k) => { const t = k / 21, s = Math.sin(t * Math.PI); return [0.5 - 0.215 * t + 0.03 * s + 0.009 * Math.sin(t * 34), -3.255 - 0.36 * t - 0.03 * s]; });
  const frame = merge(
    forward, tunnel, strutRing, skirt, lathe(boot, 'curtain', { seg: 72, rep: 4, crease: 75, bevel: 0 }),
    segment(0, { stripes: [[0.12, 0.09, AMBER]], code: 'KX-B1-1' }),
    segment(1, { name: 'KX-B1', code: 'KX-B1-2' }), segment(2, { band: [0.2, 1.42], code: 'KX-B1-3' }),
    segment(3, { stripes: [[1.1, 0.05, BLACK], [1.2, 0.05, BLACK]], code: 'KX-B1-4' }),
    ...joints.map(fieldJoint),
    ...[60, 120, 240, 300].map((d) => turn(move(box([0.02, 0.09, 0.06], 'titanium', { bevel: 0.005 }), [R + 0.008, 2.95, 0]), d)),
  );

  const nozzle = merge(
    lathe(outer, 'ablative', { seg: 72, rep: 4, crease: 60, bevel: 0 }),
    lathe([[at(-0.18) - 0.004, -0.17], [at(-0.18) + 0.06, -0.18], [at(-0.22) + 0.06, -0.22], [at(-0.24) - 0.004, -0.235]], 'titanium', { seg: 72, rep: 4 }), boltRing(at(-0.2) + 0.04, -0.22, 32, 0.0065, { down: true }),
    ...[-0.42, -0.6].map((y) => hoop(at(y), y, 0.034, 0.014, 'ablative')),
    hoop(at(-0.82), -0.82, 0.05, 0.012, 'dark'),
    // Clevises for the actuators.
    ...[45, 135].map((d) => turn(merge(...[-1, 1].map((s) => move(box([0.07, 0.06, 0.012], 'titanium', { bevel: 0.003 }), [at(-0.42) + 0.03, -0.42, s * 0.026]))), d)),
    hotSide(c, { lip: 'ablative' }),
  );
  return assemble({
    name: 'kxb1-bonfire', frame, powerhead: move(box([0.05, 0.05, 0.05], 'dark', { bevel: 0 }), [0, 0.06, 0]), nozzle, pivotY, exitY, size: R,
    actuators: [45, 135].map((d) => ({ from: polar(0.6, d, -3.5), to: polar(at(-0.42) + 0.045, d, pivotY - 0.42), r: 0.026 })),
    hull: { frame: [[0, TOP], [R, TOP], [R, skirtTop], [flare(skirtBottom), skirtBottom], [0, skirtBottom]], nozzle: [[0, -3.6], [0.3, -3.6], [0.43, exitY], [0, exitY]] },
    hot: [1, 0.4, 0.1], shininess: 0.2,
  });
}

// ── KX-G1 Mishap: Mystery Goo upper-stage engine, 2.5 m ──
const GOO_GREEN = [70, 128, 54];

/** Upright sight glass of goo between two bolted caps, with guard rods. Returns metalwork and goo apart. */
function sightGlass(r, h) {
  const cap = (s) => merge(
    lathe(s > 0 ? [[0, h / 2 + r * 0.7], [r * 0.45, h / 2 + r * 0.7], [r * 0.55, h / 2 + r * 0.45], [r * 1.35, h / 2 + r * 0.35], [r * 1.35, h / 2], [r * 0.9, h / 2]] : [[r * 0.9, -h / 2], [r * 1.35, -h / 2], [r * 1.35, -h / 2 - r * 0.35], [r * 0.55, -h / 2 - r * 0.45], [r * 0.45, -h / 2 - r * 0.7], [0, -h / 2 - r * 0.7]], 'steel', { rep: 2 }),
    boltRing(r * 1.12, s * (h / 2 + r * 0.36), 8, r * 0.09, { down: s < 0 }));
  return {
    metal: merge(cap(1), cap(-1), radial(move(place(disc(r * 0.075, h, 'polished')), [r * 1.2, 0, 0]), 6), move(lathe([[r * 1.02, r * 0.1], [r * 1.28, r * 0.1], [r * 1.28, -r * 0.1], [r * 1.02, -r * 0.1]], 'titanium', { rep: 2 }), [0, 0, 0])),
    goo: lathe([[r, h / 2], [r, -h / 2]], 'goo', { bevel: 0, rep: 1 }),
  };
}

function mishap() {
  const pivotY = -1.02, exitY = -3.02;
  const c = { throat: 0.15, exit: 0.92, top: -0.36, bottom: exitY - pivotY, wall: 0.02, chamber: 0.25, neck: 0.16, barrel: 0.17, startAngle: 36 };
  const outer = bell({ ...c, throat: c.throat + c.wall, exit: c.exit + c.wall }), at = radiusOf(outer), splitY = -1.12;

  // The pot: a glowing sphere of goo that somebody thought better of and put in a cage.
  const potY = -0.52, potR = 0.41, onPot = (lat, r = potR) => [r * Math.cos((lat * Math.PI) / 180), potY + r * Math.sin((lat * Math.PI) / 180)];
  const arc = (from, to, r, n = 9) => Array.from({ length: n }, (_, k) => onPot(from + ((to - from) * k) / (n - 1), r));
  const glass = sightGlass(0.092, 0.36), GLASS = [20, 110, 200, 290], glassAt = (m) => merge(...GLASS.map((d) => turn(move(m, [0.86, -0.42, 0]), d)));
  const frame = merge(
    thrustRing(1.25, 0.12, 0.075, GOO_GREEN, 'KX-G1 MISHAP', { bolts: 48, size: 0.013 }),
    lathe([[1.07, -0.054], [1.0, -0.115], [0.5, -0.15], [0, -0.155]], 'grey', { rep: 8, seg: 72, bevel: 0.006 }),
    radial(rib([1.03, -0.112], [0.45, -0.146], 0.05, 0.02, 'white'), 16, 11),
    lathe([[0.17, -0.12], [0.17, -0.15], ...arc(66, 42, potR + 0.022, 6), onPot(41, potR - 0.01)], 'steel', { rep: 4, crease: 50 }),
    lathe([onPot(-41, potR - 0.01), ...arc(-42, -70, potR + 0.022, 6), [0.15, -0.94], [0.15, -0.965]], 'steel', { rep: 4, crease: 50 }),
    lathe([[potR - 0.01, potY + 0.034], [potR + 0.075, potY + 0.03], [potR + 0.075, potY + 0.004], [potR + 0.066, potY], [potR + 0.075, potY - 0.004], [potR + 0.075, potY - 0.03], [potR - 0.01, potY - 0.034]], 'titanium', { rep: 4 }),
    boltRing(potR + 0.05, potY + 0.03, 28, 0.0095), boltRing(potR + 0.05, potY - 0.03, 28, 0.0095, { down: true }),
    radial(sweep(arc(46, -46, potR + 0.012, 17).map(([r, y]) => [r, y, 0]), 0.019, 'dark', { sides: 10 }), 10, 8),
    boltRing(0.318, onPot(42)[1] + 0.022, 20, 0.008), lathe([[0.3, -0.905], [0.36, -0.91], [0.36, -0.945], [0.14, -0.96]], 'titanium', { rep: 4 }), boltRing(0.33, -0.907, 20, 0.008),
    // Cage struts carry the thrust around the pot.
    ...[0, 42, 90, 180, 222, 270].map((d) => strut(polar(1.0, d, -0.12), polar(0.325, d, -0.915), 0.027, 'carbonTube')),
    glassAt(glass.metal), ...GLASS.map((d) => turn(merge(
      pipe([[0.86, -0.67, 0], [0.86, -0.75, 0], [0.66, -0.74, 0], [0.6, -0.53, 0.0], [potR + 0.06, potY, 0]], 0.026, 'steel', { ends: [1, 1], bend: 1.8 }),
      pipe([[0.86, -0.17, 0], [0.86, -0.1, 0]], 0.03, 'steel'), move(box([0.05, 0.05, 0.2], 'titanium'), [0.98, -0.2, 0]),
      line([[0.95, -0.24, 0.05], [1.0, -0.4, 0.09], [0.95, -0.62, 0.1], [0.8, -0.78, 0.05]], 0.008),
    ), d)),
    ...[132, 312].map((d) => turn(merge(
      move(avionics([0.3, 0.26, 0.17], make.equipment(d === 132 ? [196, 164, 52] : [178, 177, 172], d === 132 ? 'DO NOT LICK' : 'KX-G1 ECU'), { plugs: 5 }), [0.9, -0.29, 0]),
      cable([[0.88, -0.42, 0.06], [0.82, -0.52, 0.12], [0.62, -0.6, 0.1], [potR + 0.05, potY - 0.05, 0.05]], 0.014),
      cable([[0.88, -0.42, -0.06], [0.78, -0.58, -0.1], [0.5, -0.82, -0.08], [0.34, -0.9, -0.03]], 0.012),
    ), d)),
    ...[65, 155, 245, 335].map((d) => turn(merge(...[-1, 1].map((s) => move(box([0.12, 0.13, 0.022], 'titanium'), [0.92, -0.17, s * 0.06]))), d)),
  );
  const goo = merge(lathe(arc(50, -50, potR, 19), 'goo', { bevel: 0, seg: 60, density: 1.4 }), glassAt(glass.goo));

  const loopY = -0.98, mr = at(loopY) + 0.035;
  // Goo pumps: geared, slow and heavily built, because goo resents being hurried.
  const pump = (deg, accent) => {
    const X = 0.5, c0 = (y) => [X, y, 0], v = volute(c0(-0.3), 0.115, 0.026, 0.056, 270, 1, { reach: 0.08 });
    return turn(merge(
      move(lathe([[0, 0.06], [0.07, 0.06], [0.08, 0.03], [0.125, 0.025], [0.125, -0.02], [0.115, -0.024], [0.125, -0.028], [0.125, -0.07], [0.1, -0.075]], accent, { rep: 2 }), c0(0)), move(boltRing(0.108, 0.026, 14, 0.008), c0(0)),
      move(lathe([[0.1, -0.075], [0.105, -0.17], [0.15, -0.175], [0.15, -0.21], [0.135, -0.215], [0.145, -0.26], [0.145, -0.34], [0.115, -0.38], [0.06, -0.41], [0.06, -0.44], [0, -0.44]], 'cast', { crease: 45 }), c0(0)), move(boltRing(0.132, -0.175, 16, 0.0085), c0(0)), v.mesh,
      move(radial(move(box([0.05, 0.075, 0.01], 'cast', { bevel: 0.002 }), [0.12, -0.125, 0]), 12), c0(0)),
      pipe([[X - 0.1, -0.06, 0], [0.24, -0.06, 0]], 0.055, 'inconel', { ends: [1, 0] }), move(box([0.2, 0.05, 0.1], 'titanium'), [0.37, -0.2, 0]),
      pipe([v.end, add(v.end, [0, 0, -0.08]), polar(0.56, 322, -0.52), polar(at(-0.8) + 0.13, 314, -0.78), polar(mr + 0.004, 310, loopY)], 0.045, 'steel', { ends: [1, 0], bend: 2.2 }),
      valve(polar(0.545, 319, -0.6), sub(polar(0.56, 322, -0.52), polar(at(-0.8) + 0.13, 314, -0.78)), 0.045, polar(1, 335, 0.1)),
      cable([[X + 0.09, 0.0, 0.08], [X + 0.12, -0.12, 0.17], [0.45, -0.3, 0.25], [0.27, -0.24, 0.17]], 0.012),
    ), deg);
  };
  const TUBES = [35, 75, 105, 145, 215, 255, 285, 325];
  const tube = (d) => [polar(0.285, d, -0.1), polar(0.36, d, -0.2), polar(0.36, d, -0.36), polar(at(-0.62) + 0.09, d, -0.62), polar(at(-0.8) + 0.075, d, -0.8), polar(mr + 0.02, d, loopY + 0.03)];
  const powerhead = merge(
    bellows([0, 0.07, 0], [0, -0.03, 0], 0.125),
    lathe([[0.125, -0.02], [0.17, -0.025], [0.24, -0.045], [0.27, -0.07]], 'cast', { crease: 45 }),
    lathe([[0.27, -0.07], [0.315, -0.072], [0.315, -0.1], [0.306, -0.103], [0.315, -0.106], [0.315, -0.132], [0.26, -0.136]], 'steel', { rep: 4 }), boltRing(0.295, -0.072, 28, 0.009),
    lathe([[c.chamber, -0.1], ...chamberProfile(c)], 'inconel', { rep: 2, crease: 50, bevel: 0 }),
    // Field coils that keep the goo off the walls, most of the time.
    ...[-0.165, -0.225, -0.285].map((y, k) => merge(move(torus(0.262 - k * 0.022, 0.027, 'copper', { seg: 64 }), [0, y, 0]), move(radial(move(box([0.075, 0.03, 0.02], 'dark', { bevel: 0.003 }), [0.268 - k * 0.022, 0, 0]), 8, 22.5), [0, y, 0]))),
    pump(0, make.accent(GOO_GREEN)), pump(180, make.accent([170, 170, 166])),
    move(torus(mr, 0.044, 'steel', { seg: 72 }), [0, loopY, 0]),
    // Fittings for the glass tubes.
    ...TUBES.map((d) => { const t = tube(d); return merge(place(disc(0.03, 0.05, 'titanium'), { pos: t[0], dir: sub(t[1], t[0]) }), place(disc(0.034, 0.05, 'titanium'), { pos: t[5], dir: sub(t[5], t[4]) }), clamp(t[3], sub(t[3], t[2]), 0.023)); }),
  );
  const gooLow = merge(...TUBES.map((d) => pipe(tube(d), 0.021, 'goo', { bend: 2.4, welds: false, density: 0.8 })));
  const nozzle = merge(
    lathe(slice(outer, c.top, splitY), make.channelWall({ welds: [0.7, 0.35] }), { seg: 72, rep: 4, crease: 60, bevel: 0 }),
    ...[-0.6, -0.72, -0.84].map((y) => hoop(at(y), y, 0.022, 0.014)),
    lathe([[at(splitY + 0.03), splitY + 0.03], [at(splitY) + 0.045, splitY + 0.02], [at(splitY) + 0.045, splitY + 0.002], [at(splitY) + 0.036, splitY], [at(splitY) + 0.045, splitY - 0.002], [at(splitY) + 0.045, splitY - 0.02], [at(splitY - 0.03), splitY - 0.03]], 'titanium', { rep: 4, seg: 72, bevel: 0.003 }),
    boltRing(at(splitY) + 0.03, splitY + 0.021, 48, 0.0075), boltRing(at(splitY) + 0.03, splitY - 0.021, 48, 0.0075, { down: true }),
    lathe(slice(outer, splitY, c.bottom), 'extension', { seg: 72, rep: 4, crease: 60, bevel: 0 }),
    ...[-1.36, -1.58, -1.79].map((y) => hoop(at(y), y, 0.026, 0.012, 'extension')), hoop(at(-1.97), -1.97, 0.024, 0.016, 'extension'),
    hotSide(c, { split: splitY, lip: 'extension' }),
  );
  return assemble({
    name: 'kxg1-mishap', frame, powerhead, nozzle, goo, gooLow, pivotY, exitY, size: 1.25, rimHeight: 0.12, fairingBottom: -3.1,
    actuators: [65, 155, 245, 335].map((d) => ({ from: polar(0.92, d, -0.2), to: polar(mr + 0.04, d, pivotY + loopY + 0.02), r: 0.036 })),
    hull: { frame: [[0, 0], [1.25, 0], [1.25, -0.12], [0.6, -0.95], [0, -1.0]], nozzle: [[0, -1.04], [0.62, -1.04], [0.66, -1.5], [0.94, exitY], [0, exitY]] },
    // The bell glows the wrong colour too.
    hot: [0.5, 1, 0.22], shininess: 0.25,
  });
}

/** Goo tank, 2.5 m wide. The 1.25 m tank is the same model at half size. */
function gooTank() {
  const R = 1.25, top = 0.95, lip = 0.17, body = 1.06, inner = top - lip;
  const cap = merge(
    lathe([[0, top - 0.02], [0.92, top - 0.02], [0.95, top], [R - 0.002, top]], 'steel', { rep: 4, density: 0.35, seg: 72 }), boltRing(1.08, top, 40, 0.012),
    lathe([[R - 0.002, top], [R, top - 0.002], [R, inner + 0.002], [R - 0.002, inner]], make.rim(GOO_GREEN, 'REFINED GOO'), { seg: 72, rep: 4, mirror: false, bevel: 0 }),
    lathe([[R - 0.002, inner], [body - 0.02, inner - 0.02]], 'white', { seg: 72, rep: 8, density: 0.7 }),
  );
  const base = merge(
    lathe([[body - 0.02, 0.02 - inner], [R - 0.002, -inner]], 'white', { seg: 72, rep: 8, density: 0.7 }),
    lathe([[R - 0.002, -inner], [R, -inner - 0.002], [R, -top + 0.002], [R - 0.002, -top]], make.rim(GOO_GREEN, 'KX-GT GOO'), { seg: 72, rep: 4, mirror: false, bevel: 0 }),
    lathe([[R - 0.002, -top], [0.95, -top], [0.92, -top + 0.02], [0, -top + 0.02]], 'steel', { rep: 4, density: 0.35, seg: 72 }), boltRing(1.08, -top, 40, 0.012, { down: true }),
  );
  const tall = inner * 2 - 0.03, N = 8;
  const panel = merge(move(box([0.06, tall, 0.5], 'white', { bevel: 0.012 }), [body + 0.012, 0, 0]),
    ...[-1, 1].flatMap((s) => [move(box([0.075, tall, 0.03], 'titanium', { bevel: 0.006 }), [body + 0.004, 0, s * 0.262]), ...[-0.6, -0.36, -0.12, 0.12, 0.36, 0.6].map((y) => place(disc(0.011, 0.012, 'fastener'), { pos: [body + 0.044, y, s * 0.262], dir: [1, 0, 0] }))]));
  const hoops = [-0.46, 0, 0.46].map((y) => merge(lathe([[body - 0.02, y + 0.03], [body + 0.062, y + 0.028], [body + 0.062, y - 0.028], [body - 0.02, y - 0.03]], 'steel', { seg: 72, rep: 8 })));
  const longeron = strut([R - 0.05, inner + 0.02, 0], [R - 0.05, -inner - 0.02, 0], 0.028, 'carbonTube');
  const frame = merge(
    cap, base, radial(panel, N), ...hoops, radial(longeron, N),
    ...[0, 180].map((d) => turn(merge(
      pipe([[R - 0.03, inner + 0.03, 0.13], [R - 0.03, -inner - 0.03, 0.13]], 0.034, 'steel'), valve([R - 0.03, 0.18, 0.13], [0, 1, 0], 0.036, [1, 0, 0.6]),
      move(avionics([0.24, 0.17, 0.1], make.equipment([196, 164, 52], 'DO NOT LICK'), { plugs: 4 }), [R - 0.09, 0.27, -0.14]),
      cable([[R - 0.08, 0.13, -0.14], [R - 0.07, -0.1, -0.12], [R - 0.09, -0.4, -0.16], [R - 0.06, -inner, -0.13]], 0.013),
    ), d)),
    ...[90, 270].map((d) => turn(merge(
      line([[R - 0.06, inner, -0.12], [R - 0.06, 0.2, -0.12], [R - 0.06, -0.1, -0.17], [R - 0.06, -inner, -0.17]], 0.012),
      move(avionics([0.2, 0.14, 0.09], make.equipment([70, 72, 78], 'STIR'), { plugs: 3 }), [R - 0.09, -0.24, 0.14]),
    ), d)),
  );
  const goo = lathe([[body - 0.03, inner], [body - 0.03, -inner]], 'goo', { bevel: 0, seg: 72, rep: 1 });
  const textures = bake([{ mesh: frame }, { mesh: goo }], { reach: 0.6 });
  return {
    textures,
    model: {
      root: {
        name: 'kxgt-goo-tank',
        children: [
          { name: 'Frame', mesh: withTangents(frame), material: 0, children: [{ name: 'FrameCollider', collider: collider([[0, top], [R, top], [R, -top], [0, -top]]) }] },
          { name: 'Goo', mesh: withTangents(goo), material: 1 },
        ],
      },
      materials: [material('kxBody', 0.4), material('kxGoo', 0.8, GOO_GLOW)], textures: textureNames('kxgt-goo-tank'),
    },
  };
}

export const ENGINES = {
  'kx1-ember': ember, 'kx2-aurora': aurora, 'kx3-tempest': tempest, 'kxb1-bonfire': bonfire,
  'kxg1-mishap': mishap, 'kxgt-goo-tank': gooTank,
};
