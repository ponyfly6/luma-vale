import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

test('voxel renderer exposes instanced terrain, picking, targeting, and cleanup contracts', async () => {
  const source = await read('src/render/voxel-renderer.js');

  assert.ok(source.includes(`from '${THREE_CDN}'`));
  assert.match(source, /export class VoxelRenderer/);
  assert.match(source, /new THREE\.BoxGeometry\s*\(/);
  assert.match(source, /new THREE\.InstancedMesh\s*\(/);
  assert.match(source, /world\.isExposed\s*\(/);
  assert.match(source, /setColorAt\s*\(/);
  assert.match(source, /depthWrite:\s*false/);
  assert.match(source, /rebuild\s*\(/);
  assert.match(source, /raycast\s*\(/);
  assert.match(source, /setTarget\s*\(/);
  assert.match(source, /clearTarget\s*\(/);
  assert.match(source, /dispose\s*\(/);
});

test('atmosphere exposes a procedural day-night lighting rig', async () => {
  const source = await read('src/render/atmosphere.js');

  assert.ok(source.includes(`from '${THREE_CDN}'`));
  assert.match(source, /export class Atmosphere/);
  assert.match(source, /new THREE\.HemisphereLight\s*\(/);
  assert.match(source, /new THREE\.DirectionalLight\s*\(/);
  assert.match(source, /new THREE\.Points\s*\(/);
  assert.match(source, /new THREE\.Fog\s*\(/);
  assert.match(source, /150/);
  for (const label of ['Dawn', 'Day', 'Dusk', 'Night']) {
    assert.ok(source.includes(label), `atmosphere should include ${label}`);
  }
  assert.match(source, /update\s*\(/);
  assert.match(source, /return\s*\{\s*phase,\s*label\s*\}/);
  assert.match(source, /resizeShadowBounds\s*\(/);
  assert.match(source, /dispose\s*\(/);
});

test('voxel creature exposes a terrain-aware procedural mossling', async () => {
  const source = await read('src/render/creature.js');

  assert.ok(source.includes(`from '${THREE_CDN}'`));
  assert.match(source, /export class VoxelCreature/);
  assert.match(source, /new THREE\.BoxGeometry\s*\(/);
  assert.match(source, /mossling/i);
  assert.match(source, /getSurfaceY\s*\(/);
  assert.match(source, /inBounds\s*\(/);
  assert.match(source, /waterLevel/);
  assert.match(source, /leaves\?|log\|trunk/);
  assert.match(source, /playerPosition/);
  assert.match(source, /update\s*\(/);
  assert.match(source, /dispose\s*\(/);
});
