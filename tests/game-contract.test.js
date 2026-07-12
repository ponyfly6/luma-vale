import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('player module exposes first-person movement controls', async () => {
  const source = await read('src/player.js');
  assert.match(source, /export class FirstPersonPlayer/);
  assert.match(source, /handleMouseMove\s*\(/);
  assert.match(source, /update\s*\(/);
  assert.match(source, /tryJump\s*\(/);
  assert.match(source, /getAABB\s*\(/);
});

test('main game wires required interaction and gameplay loops', async () => {
  const source = await read('src/main.js');
  for (const required of [
    'requestPointerLock',
    'pointerlockchange',
    'contextmenu',
    'Raycaster',
    'canPlaceBlock',
    'craftPlanks',
    'VoxelCreature',
    'Atmosphere',
    'requestAnimationFrame',
  ]) {
    assert.ok(source.includes(required), `main.js should include ${required}`);
  }
});

test('documentation includes direct local run and seed instructions', async () => {
  const source = await read('README.md');
  assert.match(source, /python3 -m http\.server 8000/);
  assert.match(source, /AURORA-1847/);
  assert.match(source, /\?seed=/);
});

test('simulation preserves real-time deltas at common low frame rates', async () => {
  const [main, player] = await Promise.all([read('src/main.js'), read('src/player.js')]);
  assert.match(main, /Math\.min\(this\.clock\.getDelta\(\),\s*0\.1\)/);
  assert.match(player, /Math\.min\(delta,\s*0\.1\)/);
});
