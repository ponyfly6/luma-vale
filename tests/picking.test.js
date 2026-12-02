import assert from 'node:assert/strict';
import test from 'node:test';
import { pickVoxel } from '../src/core/picking.js';

function pick(cells, origin, direction, far = 6, near = 0) {
  const world = {
    get: (x, y, z) => cells[[x, y, z]],
    isExposed: () => true,
  };
  return pickVoxel(world, { origin, direction }, near, far);
}

test('aim passes through water, selects leaves, and respects reach', () => {
  const cells = { '1,0,0': 'water', '2,0,0': 'leaves', '3,0,0': 'stone' };
  const origin = { x: 0, y: 0, z: 0 };
  const direction = { x: 1, y: 0, z: 0 };
  assert.equal(pick(cells, origin, direction, 1.49), null);
  assert.deepEqual(pick(cells, origin, direction, 1.5), {
    block: { x: 2, y: 0, z: 0, type: 'leaves' },
    normal: { x: -1, y: 0, z: 0 },
    distance: 1.5,
  });
  assert.equal(pick(cells, origin, direction, 6, 2).block.type, 'stone');
});

test('a ray starting on a negative-coordinate face can target either side', () => {
  const cells = { '-1,0,0': 'grass', '-2,0,0': 'dirt' };
  for (const sign of [-1, 1]) {
    const hit = pick(cells, { x: -1.5, y: 0, z: 0 }, { x: sign, y: 0, z: 0 });
    assert.equal(hit.distance, 0);
    assert.equal(hit.normal.x, -sign);
    assert.equal(hit.block.x, sign > 0 ? -1 : -2);
  }
});

test('diagonal rays skip cells touched only at a corner', () => {
  const cells = { '1,0,0': 'grass', '1,1,0': 'stone' };
  const hit = pick(cells, { x: 0, y: 0, z: 0 }, { x: Math.SQRT1_2, y: Math.SQRT1_2, z: 0 });
  assert.equal(hit.block.type, 'stone');
  assert.ok(Math.abs(hit.distance - Math.SQRT1_2) < 1e-12);
});
