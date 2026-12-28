/**
 * Offline sanity checks for everything KSP or Waterfall would otherwise only
 * complain about (or silently ignore) at runtime. Usage: node tools/validate.mjs
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMu } from './lib/mu.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const gameData = join(root, 'GameData');
const mod = join(gameData, 'KXPropulsion');
const problems = [];
const fail = (where, message) => problems.push(`${where}: ${message}`);

// Properties exposed by the Waterfall 0.11 shaders this mod uses.
const words = (s) => new Set(s.trim().split(/\s+/));
const COMMON = '_MainTex _StartTint _EndTint _TintFalloff _Falloff _FalloffStart _Fresnel _FresnelInvert _Noise _Brightness _FadeIn _FadeOut _Seed _SpeedX _SpeedY _TileX _TileY ';
const SHADERS = {
  'Waterfall/Additive (Dynamic)': words(`${COMMON} _ExpandOffset _ExpandLinear _ExpandSquare _ExpandBounded _Symmetry _SymmetryStrength`),
  'Waterfall/Additive Echo (Dynamic)': words(`${COMMON} _ExpandLinear _ExpandSquare _ExpandBounded _ExpandLength _Echos _EchoLength _Stretch _EchoFalloff _Dimming`),
  'Waterfall/Additive Cones (Volumetric)': words(`${COMMON} _TintFresnel _LengthBrightness _NoiseFresnel _ConeLength _Stretch _ExitLength _ExitStart _ConeExpansion _ConeFade _ConeFadeStart _Smoothness _Asymmetry`),
  'Waterfall/Additive (Volumetric)': words(`${COMMON} _TintFresnel _LengthBrightness _ExpandLinear _ExpandSquare`),
  'Waterfall/Alpha (Dynamic)': words(`${COMMON.replace('_Brightness', '_Intensity')} _ExpandOffset _ExpandLinear _ExpandSquare _ExpandBounded`),
  'Waterfall/Distortion (Dynamic)': words('_DistortionTex _Falloff _FalloffStart _Fresnel _FresnelInvert _Strength _Highlight _Blur _Swirl _FadeIn _FadeOut _SpeedX _SpeedY _TileX _TileY _ExpandOffset _ExpandLinear _ExpandSquare _ExpandBounded'),
};
const MODEL_TRANSFORMS = {
  'Waterfall/FX/fx-cylinder': 'Cylinder',
  'Waterfall/FX/fx-volumetric-cones': 'Waterfall/FX/fx-volumetric-cones(Clone)',
  'Waterfall/FX/fx-volumetric-simple': 'Waterfall/FX/fx-volumetric-simple(Clone)',
  'Waterfall/FX/fx-point-light': 'Light',
};
const TECH = words('start basicRocketry generalRocketry advRocketry heavyRocketry propulsionSystems heavierRocketry precisionPropulsion veryHeavyRocketry nuclearPropulsion');

class Node {
  constructor(name) { this.name = name; this.values = []; this.nodes = []; }
  get(key) { return this.values.find(([k]) => k === key)?.[1]; }
  all(key) { return this.values.filter(([k]) => k === key).map(([, v]) => v); }
  children(name) { return this.nodes.filter((n) => n.name === name); }
  module(name) { return this.children('MODULE').find((m) => m.get('name') === name); }
}

function parseCfg(text, where) {
  const top = new Node('root'), stack = [top];
  let pending = null;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (!line) return;
    if (line === '{') {
      if (!pending) return fail(`${where}:${i + 1}`, 'unexpected {');
      const node = new Node(pending); stack.at(-1).nodes.push(node); stack.push(node); pending = null;
    } else if (line === '}') {
      if (stack.length === 1) return fail(`${where}:${i + 1}`, 'unexpected }');
      stack.pop();
    } else if (line.includes('=')) {
      const at = line.indexOf('='); stack.at(-1).values.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
    } else if (/[{}]/.test(line)) fail(`${where}:${i + 1}`, 'put braces on their own line');
    else pending = line;
  });
  if (stack.length !== 1) fail(where, `${stack.length - 1} unclosed {`);
  return top;
}

const files = readdirSync(mod, { recursive: true }).map((f) => join(mod, f));
const cfgs = files.filter((f) => f.endsWith('.cfg')).map((f) => {
  const where = relative(root, f).replaceAll('\\', '/');
  return { where, node: parseCfg(readFileSync(f, 'utf8'), where) };
});
const collect = (name) => cfgs.flatMap(({ where, node }) => node.children(name).map((n) => ({ where, node: n })));
const hasTexture = (path) => path.startsWith('Waterfall/') || ['dds', 'png'].some((e) => existsSync(join(gameData, `${path}.${e}`)));

function checkCurve(where, curve, width) {
  if (!curve) return fail(where, 'missing curve');
  const keys = curve.all('key').map((k) => k.split(/[\s,]+/).map(Number));
  if (!keys.length) fail(where, `${curve.name} has no keys`);
  keys.forEach((k, i) => {
    if (k.some(Number.isNaN) || (width && k.length !== width)) fail(where, `${curve.name} has a malformed key`);
    if (i && k[0] <= keys[i - 1][0]) fail(where, `${curve.name} keys are not in ascending order`);
  });
}

// ── Plume templates ──
const templates = new Map();
for (const { where, node } of collect('EFFECTTEMPLATE')) {
  const name = node.get('templateName'), controllers = new Set(), effects = new Set();
  if (templates.has(name)) fail(where, `duplicate template ${name}`);
  templates.set(name, controllers);
  for (const effect of node.children('EFFECT')) {
    const at = `${where} › ${effect.get('name')}`;
    if (effects.has(effect.get('name'))) fail(at, 'duplicate effect name');
    effects.add(effect.get('name'));
    const [model] = effect.children('MODEL'), expected = MODEL_TRANSFORMS[model.get('path')];
    if (!expected) fail(at, `unknown model ${model.get('path')}`);
    const [material] = model.children('MATERIAL'), props = material && SHADERS[material.get('shader')];
    if (material && !props) fail(at, `unknown shader ${material.get('shader')}`);
    for (const f of material?.children('FLOAT') ?? []) {
      if (!props?.has(f.get('floatName'))) fail(at, `shader has no ${f.get('floatName')}`);
      if (!Number.isFinite(Number(f.get('value')))) fail(at, `${f.get('floatName')} is not a number`);
    }
    for (const c of material?.children('COLOR') ?? []) if (!props?.has(c.get('colorName'))) fail(at, `shader has no ${c.get('colorName')}`);
    for (const t of material?.children('TEXTURE') ?? []) {
      if (!props?.has(t.get('textureSlotName'))) fail(at, `shader has no ${t.get('textureSlotName')}`);
      if (!hasTexture(t.get('texturePath'))) fail(at, `missing texture ${t.get('texturePath')}`);
    }
    for (const m of effect.nodes.filter((n) => n.name.endsWith('MODIFIER'))) {
      const here = `${at} › ${m.get('name')}`;
      controllers.add(m.get('controllerName'));
      if (m.get('useRandomness') === 'True') controllers.add(m.get('randomnessController'));
      if (m.get('transformName') !== expected) fail(here, `transformName should be ${expected}`);
      if (!['REPLACE', 'MULTIPLY', 'ADD', 'SUBTRACT'].includes(m.get('combinationType'))) fail(here, 'bad combinationType');
      if (m.name === 'FLOATMODIFIER' && !props?.has(m.get('floatName'))) fail(here, `shader has no ${m.get('floatName')}`);
      const curves = ['SCALEMODIFIER', 'POSITIONMODIFIER'].includes(m.name) ? ['xCurve', 'yCurve', 'zCurve'] : ['floatCurve'];
      for (const c of curves) checkCurve(here, m.children(c)[0], 4);
    }
  }
}

// ── Localisation ──
const strings = new Map(collect('Localization').flatMap(({ node }) => node.children('en-us').flatMap((n) => n.values)));

// ── Models ──
const models = new Map();
for (const f of files.filter((x) => x.endsWith('.mu'))) {
  const where = relative(root, f).replaceAll('\\', '/');
  try {
    const mu = readMu(readFileSync(f));
    models.set(relative(gameData, f).replaceAll('\\', '/').replace(/\.mu$/, ''), mu);
    for (const t of mu.textures) if (!existsSync(join(f, '..', t.name))) fail(where, `missing texture ${t.name}`);
    for (const o of mu.objects) {
      const mesh = o.mesh ?? o.collider;
      if (!mesh) continue;
      if (mesh.count > 65535) fail(where, `${o.name} exceeds 65535 vertices`);
      if (mesh.i.some((k) => k < 0 || k >= mesh.count)) fail(where, `${o.name} has out-of-range indices`);
      if ([mesh.v, mesh.n, mesh.uv, mesh.t].some((a) => a?.some((x) => !Number.isFinite(x)))) fail(where, `${o.name} contains NaN`);
      if (o.collider && mesh.i.length / 3 > 255) fail(where, `${o.name} exceeds PhysX's 255-triangle convex limit`);
    }
  } catch (e) { fail(where, e.message); }
}

// ── Smoke plugin ──
const fieldsOf = (module) => new Map([['name', 'string'], ...[...readFileSync(join(root, `src/${module}.cs`), 'utf8').matchAll(/\[KSPField\] public (\w+) (\w+) =/g)].map(([, type, name]) => [name, type])]);
const smokeFields = fieldsOf('ModuleKXSmokeTrail'), gooFields = fieldsOf('ModuleKXGoo');
function checkFields(where, module, node, fields) {
  for (const [key, value] of node.values) {
    if (!fields.has(key)) fail(where, `${module} has no field called ${key}`);
    else if (fields.get(key) === 'float' && !(Number(value) >= 0)) fail(where, `${module}.${key} is not a number`);
    else if (fields.get(key) === 'Vector3' && value.split(',').map(Number).filter(Number.isFinite).length !== 3) fail(where, `${module}.${key} needs three numbers`);
  }
}
if (!existsSync(join(mod, 'Plugins/KXPropulsion.dll'))) fail('Plugins', 'KXPropulsion.dll is missing: run tools/build-plugin.ps1');
if (!existsSync(join(mod, 'FX/kx-smoke.bundle'))) fail('FX', 'kx-smoke.bundle is missing: run tools/build-shaders.ps1');
if (!hasTexture('KXPropulsion/FX/kx-smoke')) fail('FX', 'kx-smoke is missing');

// ── Resources and the recipes that make them ──
const RESOURCES = new Set(words('LiquidFuel Oxidizer SolidFuel MonoPropellant Ore ElectricCharge'));
for (const { where, node } of collect('RESOURCE_DEFINITION')) {
  RESOURCES.add(node.get('name'));
  for (const key of ['displayName', 'abbreviation']) if (!strings.has(node.get(key))) fail(where, `no localisation for ${node.get(key)}`);
  if (!(Number(node.get('density')) > 0)) fail(where, `${node.get('name')} has no density`);
}
for (const { where, node } of cfgs.flatMap(({ where, node }) => node.nodes.filter((n) => n.name.startsWith('@PART')).map((n) => ({ where, node: n })))) {
  for (const m of node.children('MODULE')) {
    for (const key of ['ConverterName', 'StartActionName', 'StopActionName']) if (!strings.has(m.get(key))) fail(where, `no localisation for ${m.get(key)}`);
    for (const r of [...m.children('INPUT_RESOURCE'), ...m.children('OUTPUT_RESOURCE')]) if (!RESOURCES.has(r.get('ResourceName'))) fail(where, `unknown resource ${r.get('ResourceName')}`);
  }
}

// ── Parts ──
const names = new Set();
for (const { where, node: part } of collect('PART')) {
  const name = part.get('name');
  if (names.has(name)) fail(where, `duplicate part ${name}`);
  names.add(name);
  if (!TECH.has(part.get('TechRequired'))) fail(where, `unknown tech node ${part.get('TechRequired')}`);
  for (const key of ['title', 'manufacturer', 'description', 'tags']) if (!strings.has(part.get(key))) fail(where, `no localisation for ${part.get(key)}`);

  const mu = models.get(part.children('MODEL')[0]?.get('model'));
  if (!mu) { fail(where, 'model not found'); continue; }
  const has = (t) => mu.objects.some((o) => o.name === t);
  const needs = (t, by) => { if (!has(t)) fail(where, `${by} refers to missing transform ${t}`); };
  for (const r of part.children('RESOURCE')) {
    if (!RESOURCES.has(r.get('name'))) fail(where, `unknown resource ${r.get('name')}`);
    if (!(Number(r.get('amount')) <= Number(r.get('maxAmount')))) fail(where, `${r.get('name')} holds more than it can`);
  }
  const engine = part.module('ModuleEnginesFX'), plume = part.module('ModuleWaterfallFX'), goo = part.module('ModuleKXGoo');
  if (goo) {
    if (!has('Goo')) fail(where, 'ModuleKXGoo needs a model with a Goo object');
    if ((goo.get('engineID') ?? '') !== (engine?.get('engineID') ?? '')) fail(where, 'ModuleKXGoo.engineID does not match the engine');
    checkFields(where, 'ModuleKXGoo', goo, gooFields);
  }
  if (!engine) continue; // Tanks end here.
  for (const p of engine.children('PROPELLANT')) if (!RESOURCES.has(p.get('name'))) fail(where, `unknown propellant ${p.get('name')}`);
  needs(engine.get('thrustVectorTransformName'), 'ModuleEnginesFX');
  needs(part.module('ModuleGimbal').get('gimbalTransformName'), 'ModuleGimbal');
  const shroud = part.module('ModuleJettison'), smoke = part.module('ModuleKXSmokeTrail');
  if (shroud) needs(shroud.get('jettisonName'), 'ModuleJettison');
  for (const c of part.module('FXModuleLookAtConstraint').children('CONSTRAINLOOKFX')) { needs(c.get('targetName'), 'LookAt'); needs(c.get('rotatorsName'), 'LookAt'); }
  const clip = part.module('FXModuleAnimateThrottle').get('animationName');
  if (!mu.objects.some((o) => o.animations?.some((a) => a.name === clip))) fail(where, `no animation called ${clip}`);
  checkCurve(where, engine.children('atmosphereCurve')[0]);
  if (engine.get('useThrustCurve') === 'True') checkCurve(where, engine.children('thrustCurve')[0]);
  const effects = part.children('EFFECTS')[0].nodes.map((n) => n.name);
  for (const [key, value] of engine.values) if (key.endsWith('EffectName') && !effects.includes(value)) fail(where, `${key} refers to missing effect ${value}`);
  const index = Number(part.module('ModuleSurfaceFX').get('thrustProviderModuleIndex'));
  if (part.children('MODULE')[index] !== engine) fail(where, 'thrustProviderModuleIndex does not point at the engine');

  const id = engine.get('engineID');
  if (smoke) {
    if (smoke.get('engineID') !== id) fail(where, 'ModuleKXSmokeTrail.engineID does not match the engine');
    needs(smoke.get('transformName') ?? 'thrustTransform', 'ModuleKXSmokeTrail');
    checkFields(where, 'ModuleKXSmokeTrail', smoke, smokeFields);
  }
  if (plume.get('engineID') !== id) fail(where, 'ModuleWaterfallFX.engineID does not match the engine');
  const provided = plume.children('CONTROLLER').map((c) => {
    if (c.get('engineID') && c.get('engineID') !== id) fail(where, `controller ${c.get('name')} targets another engine`);
    return c.get('name');
  });
  for (const t of plume.children('TEMPLATE')) {
    const wanted = templates.get(t.get('templateName'));
    if (!wanted) { fail(where, `unknown template ${t.get('templateName')}`); continue; }
    // Waterfall defaults an omitted scale to zero, which makes the plume invisible.
    for (const key of ['position', 'rotation', 'scale']) if (!t.get(key)) fail(where, `TEMPLATE needs an explicit ${key}`);
    for (const c of wanted) if (!provided.includes(c)) fail(where, `template needs a "${c}" controller`);
  }
}

for (const { where, node } of collect('WATERFALL_TEXTURE')) if (!hasTexture(node.get('path'))) fail(where, `missing texture ${node.get('path')}`);

// ── Version ──
const { VERSION: v } = JSON.parse(readFileSync(join(mod, 'KXPropulsion.version'), 'utf8'));
const version = `${v.MAJOR}.${v.MINOR}.${v.PATCH}`;
const latest = readFileSync(join(root, 'CHANGELOG.md'), 'utf8').match(/^## \[(\d+\.\d+\.\d+)\]/m)?.[1];
if (latest !== version) fail('CHANGELOG.md', `latest entry is ${latest}, but the .version file says ${version}`);

if (problems.length) {
  console.error(problems.map((p) => `✗ ${p}`).join('\n'));
  console.error(`\n${problems.length} problem(s) found.`);
  process.exit(1);
}
console.log(`✓ KX Propulsion ${version}: ${names.size} parts, ${templates.size} plumes, ${models.size} models, ${cfgs.length} configs`);
