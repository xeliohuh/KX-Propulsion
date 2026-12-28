/** Regenerates every binary in GameData/KXPropulsion. Usage: node tools/build-assets.mjs [engines|fx|<engine name>] */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, workerData } from 'node:worker_threads';
import { ENGINES } from './lib/engines.mjs';
import { SIZE } from './lib/bake.mjs';
import { paintPlumeTextures } from './lib/plume-textures.mjs';
import { encodeDds } from './lib/dds.mjs';
import { writeMu } from './lib/mu.mjs';

const mod = new URL('../GameData/KXPropulsion/', import.meta.url);
const save = (path, data) => {
  const url = new URL(path, mod);
  mkdirSync(new URL('.', url), { recursive: true });
  writeFileSync(url, data);
  console.log(`${(data.length / 1024).toFixed(0).padStart(6)} KiB  ${fileURLToPath(url).split('KXPropulsion').at(-1).slice(1)}`);
};

if (!isMainThread) {
  const name = workerData, { model, textures: t } = ENGINES[name]();
  console.log(`${name}: ${t.triangles} triangles`);
  save(`Assets/${name}.mu`, writeMu(model));
  save(`Assets/${name}.dds`, encodeDds(t.diffuse, SIZE));
  save(`Assets/${name}-nrm.dds`, encodeDds(t.normal, SIZE));
  save(`Assets/${name}-glow.dds`, encodeDds(t.emissive, t.emissiveSize, { alpha: false }));
} else {
  const only = process.argv[2];
  if (process.env.KX_DRAFT) console.warn('KX_DRAFT is set: do not commit these files.');
  // Baking is slow, so each engine gets a thread of its own.
  for (const name of Object.keys(ENGINES)) if (!only || only === 'engines' || only === name) new Worker(new URL(import.meta.url), { workerData: name });
  if (!only || only === 'fx') for (const [name, { image, size }] of Object.entries(paintPlumeTextures())) save(`FX/${name}.dds`, encodeDds(image, size));
}
