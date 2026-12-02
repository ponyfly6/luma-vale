import test from 'node:test';
import assert from 'node:assert/strict';

import { BLOCK_TYPES, BLOCK_DEFS, HOTBAR_TYPES } from '../src/core/blocks.js';
import { hashSeed, createRng, valueNoise2D, fbm2D } from '../src/core/random.js';
import {
  blockKey,
  parseBlockKey,
  DIRECTIONS,
  VoxelWorldData,
} from '../src/core/world.js';
import { Inventory, RECIPES } from '../src/core/inventory.js';
import {
  saveWorldState,
  loadWorldState,
  clearWorldState,
  saveSettings,
  loadSettings,
} from '../src/core/storage.js';
import {
  DEFAULT_PLAYER_SIZE,
  playerAABB,
  aabbIntersectsBlock,
  collidesAt,
  canPlaceBlock,
} from '../src/core/collision.js';

function worldSignature(world) {
  return [...world.blocks.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, type]) => `${key}:${type}`)
    .join('|');
}

function createCollisionWorld() {
  const blocks = new Map();

  return {
    blocks,
    maxHeight: 16,
    inBounds(x, z) {
      return Number.isInteger(x)
        && Number.isInteger(z)
        && x >= -4
        && x < 4
        && z >= -4
        && z < 4;
    },
    get(x, y, z) {
      return blocks.get(blockKey(x, y, z));
    },
    isSolid(x, y, z) {
      const type = this.get(x, y, z);
      return type ? BLOCK_DEFS[type].solid : false;
    },
    set(x, y, z, type) {
      blocks.set(blockKey(x, y, z), type);
    },
  };
}

test('block catalog exposes required materials and a useful hotbar', () => {
  const required = [
    'grass',
    'dirt',
    'stone',
    'sand',
    'water',
    'log',
    'leaves',
    'planks',
    'stone_brick',
    'glass',
    'lantern',
    'sapling',
    'cobblestone',
    'snow',
    'pine_leaves',
    'flower',
    'glow_shroom',
  ];

  assert.deepEqual(Object.values(BLOCK_TYPES).sort(), required.sort());
  for (const type of required) {
    assert.equal(typeof BLOCK_DEFS[type].color, 'string');
    assert.equal(typeof BLOCK_DEFS[type].solid, 'boolean');
  }

  assert.equal(BLOCK_DEFS[BLOCK_TYPES.WATER].solid, false);
  assert.equal(BLOCK_DEFS[BLOCK_TYPES.LEAVES].solid, false);
  assert.equal(BLOCK_DEFS[BLOCK_TYPES.PINE_LEAVES].solid, false);
  assert.equal(BLOCK_DEFS[BLOCK_TYPES.FLOWER].solid, false);
  assert.equal(BLOCK_DEFS[BLOCK_TYPES.GLOW_SHROOM].solid, false);
  assert.equal(BLOCK_DEFS[BLOCK_TYPES.SAPLING].solid, false);
  assert.ok(BLOCK_DEFS[BLOCK_TYPES.LANTERN].emissive);
  assert.ok(BLOCK_DEFS[BLOCK_TYPES.GLOW_SHROOM].emissive);
  for (const type of [
    BLOCK_TYPES.GRASS,
    BLOCK_TYPES.DIRT,
    BLOCK_TYPES.STONE,
    BLOCK_TYPES.SAND,
    BLOCK_TYPES.PLANKS,
    BLOCK_TYPES.LOG,
    BLOCK_TYPES.LEAVES,
    BLOCK_TYPES.STONE_BRICK,
    BLOCK_TYPES.LANTERN,
  ]) {
    assert.ok(HOTBAR_TYPES.includes(type));
  }
});

test('seeded random helpers are deterministic and seed-sensitive', () => {
  assert.equal(hashSeed('island-seed'), hashSeed('island-seed'));
  assert.notEqual(hashSeed('island-seed'), hashSeed('different-seed'));

  const sequenceA = createRng('island-seed');
  const sequenceB = createRng('island-seed');
  const sequenceC = createRng('different-seed');
  const valuesA = Array.from({ length: 8 }, () => sequenceA());
  const valuesB = Array.from({ length: 8 }, () => sequenceB());
  const valuesC = Array.from({ length: 8 }, () => sequenceC());

  assert.deepEqual(valuesA, valuesB);
  assert.notDeepEqual(valuesA, valuesC);
  assert.ok(valuesA.every((value) => value >= 0 && value < 1));
  assert.equal(valueNoise2D(2.25, -4.5, 'noise'), valueNoise2D(2.25, -4.5, 'noise'));
  assert.notEqual(valueNoise2D(2.25, -4.5, 'noise'), valueNoise2D(2.25, -4.5, 'other'));
  assert.equal(fbm2D(1.75, 3.5, 'noise'), fbm2D(1.75, 3.5, 'noise'));
});

test('world keys round-trip and directions cover all six neighbors', () => {
  assert.equal(blockKey(-3, 12, 7), '-3,12,7');
  assert.deepEqual(parseBlockKey('-3,12,7'), { x: -3, y: 12, z: 7 });
  assert.equal(DIRECTIONS.length, 6);
  assert.equal(new Set(DIRECTIONS.map(({ x, y, z }) => `${x},${y},${z}`)).size, 6);
});

test('world generation produces identical maps for the same seed and variation for another', () => {
  const options = { size: 32, maxHeight: 24, waterLevel: 7 };
  const first = new VoxelWorldData('repeatable', options);
  const second = new VoxelWorldData('repeatable', options);
  const different = new VoxelWorldData('changed', options);

  assert.equal(worldSignature(first), worldSignature(second));
  assert.notEqual(worldSignature(first), worldSignature(different));
  assert.equal(first.size, 32);
  assert.equal(first.halfSize, 16);
  assert.equal(first.inBounds(-16, -16), true);
  assert.equal(first.inBounds(15, 15), true);
  assert.equal(first.inBounds(16, 0), false);
});

test('generated island includes layered terrain, shoreline, water, hills, and multiple trees', () => {
  const world = new VoxelWorldData('materials-and-trees');
  const counts = world.getBlockCounts();

  for (const type of [
    BLOCK_TYPES.GRASS,
    BLOCK_TYPES.DIRT,
    BLOCK_TYPES.STONE,
    BLOCK_TYPES.SAND,
    BLOCK_TYPES.WATER,
  ]) {
    assert.ok(counts[type] > 0, `expected generated ${type}`);
  }
  assert.ok(counts[BLOCK_TYPES.LOG] >= 6, 'expected trunks from multiple trees');
  assert.ok(counts[BLOCK_TYPES.LEAVES] >= 20, 'expected leafy tree canopies');

  const dryTerrainHeights = [];
  for (let x = -world.halfSize; x < world.halfSize; x += 1) {
    for (let z = -world.halfSize; z < world.halfSize; z += 1) {
      for (let y = world.maxHeight - 1; y >= 0; y -= 1) {
        const type = world.get(x, y, z);
        if ([BLOCK_TYPES.GRASS, BLOCK_TYPES.DIRT, BLOCK_TYPES.STONE, BLOCK_TYPES.SAND].includes(type)) {
          if (y > world.waterLevel) dryTerrainHeights.push(y);
          break;
        }
      }
    }
  }

  assert.ok(Math.max(...dryTerrainHeights) - Math.min(...dryTerrainHeights) >= 3);
});

test('world mutation helpers and exposed-face checks use integer bounded cells', () => {
  const world = new VoxelWorldData('mutation', { size: 20, maxHeight: 20, waterLevel: 6 });
  const y = world.maxHeight - 1;

  world.set(0, y, 0, BLOCK_TYPES.PLANKS);
  assert.equal(world.get(0, y, 0), BLOCK_TYPES.PLANKS);
  assert.equal(world.isSolid(0, y, 0), true);
  assert.equal(world.isExposed(0, y, 0), true);

  world.remove(0, y, 0);
  assert.equal(world.get(0, y, 0), undefined);
  assert.equal(world.set(world.halfSize, y, 0, BLOCK_TYPES.DIRT), false);
  assert.equal(world.get(0.5, y, 0), undefined);
});

test('findSpawn returns dry solid footing with empty headroom and no collision', () => {
  const world = new VoxelWorldData('safe-spawn');
  const spawn = world.findSpawn();
  const groundY = spawn.y - 0.5;
  const groundType = world.get(spawn.x, groundY, spawn.z);

  assert.equal(world.inBounds(spawn.x, spawn.z), true);
  assert.ok(Number.isInteger(spawn.x));
  assert.ok(Number.isInteger(spawn.z));
  assert.ok(Number.isInteger(groundY));
  assert.equal(world.isSolid(spawn.x, groundY, spawn.z), true);
  assert.notEqual(groundType, BLOCK_TYPES.WATER);
  assert.notEqual(groundType, BLOCK_TYPES.LEAVES);
  assert.equal(world.get(spawn.x, groundY + 1, spawn.z), undefined);
  assert.equal(world.get(spawn.x, groundY + 2, spawn.z), undefined);
  assert.equal(collidesAt(world, spawn), false);
});

test('inventory tracks counts and crafts four planks from one log', () => {
  const inventory = new Inventory({ [BLOCK_TYPES.LOG]: 1, [BLOCK_TYPES.DIRT]: 2 });

  assert.equal(inventory.get(BLOCK_TYPES.DIRT), 2);
  assert.equal(inventory.has(BLOCK_TYPES.LOG), true);
  assert.equal(inventory.craftPlanks(), true);
  assert.equal(inventory.get(BLOCK_TYPES.LOG), 0);
  assert.equal(inventory.get(BLOCK_TYPES.PLANKS), 4);
  assert.equal(inventory.craftPlanks(), false);
  assert.equal(inventory.remove(BLOCK_TYPES.PLANKS, 3), true);
  assert.equal(inventory.remove(BLOCK_TYPES.PLANKS, 2), false);
  assert.equal(inventory.get(BLOCK_TYPES.PLANKS), 1);
  assert.deepEqual(inventory.toJSON(), {
    [BLOCK_TYPES.LOG]: 0,
    [BLOCK_TYPES.DIRT]: 2,
    [BLOCK_TYPES.PLANKS]: 1,
  });
});

test('collision uses block-centered cells and ignores non-solid water and leaves', () => {
  const world = createCollisionWorld();
  const feet = { x: 0, y: 0.5, z: 0 };
  const aabb = playerAABB(feet);

  assert.deepEqual(DEFAULT_PLAYER_SIZE, { radius: 0.32, height: 1.78 });
  assert.equal(aabbIntersectsBlock(aabb, 0, 0, 0), false, 'touching the floor is allowed');
  assert.equal(aabbIntersectsBlock(aabb, 0, 1, 0), true);

  world.set(0, 0, 0, BLOCK_TYPES.STONE);
  assert.equal(collidesAt(world, feet), false);
  world.set(0, 1, 0, BLOCK_TYPES.WATER);
  assert.equal(collidesAt(world, feet), false);
  world.set(0, 1, 0, BLOCK_TYPES.LEAVES);
  assert.equal(collidesAt(world, feet), false);
  world.set(0, 1, 0, BLOCK_TYPES.STONE);
  assert.equal(collidesAt(world, feet), true);
});

test('placement rejects occupied, out-of-bounds, and player-intersecting cells', () => {
  const world = createCollisionWorld();
  const feet = { x: 0, y: 0.5, z: 0 };

  assert.equal(canPlaceBlock(world, 1, 1, 0, feet), true);
  assert.equal(canPlaceBlock(world, 0, 1, 0, feet), false);
  assert.equal(canPlaceBlock(world, 4, 1, 0, feet), false);
  assert.equal(canPlaceBlock(world, 1, -1, 0, feet), false);
  assert.equal(canPlaceBlock(world, 1, world.maxHeight, 0, feet), false);

  world.set(2, 1, 0, BLOCK_TYPES.WATER);
  assert.equal(canPlaceBlock(world, 2, 1, 0, feet), false);
});

test('inventory supports multi-recipe crafting for lantern, masonry, glass, and saplings', () => {
  assert.ok(RECIPES.length >= 5);
  const inv = new Inventory({
    [BLOCK_TYPES.PLANKS]: 1,
    [BLOCK_TYPES.LEAVES]: 3,
    [BLOCK_TYPES.STONE]: 2,
    [BLOCK_TYPES.SAND]: 1,
  });

  assert.equal(inv.canCraft('lantern'), true);
  assert.equal(inv.craft('lantern'), true);
  assert.equal(inv.get(BLOCK_TYPES.LANTERN), 2);
  assert.equal(inv.get(BLOCK_TYPES.PLANKS), 0);

  assert.equal(inv.craft('stone_brick'), true);
  assert.equal(inv.get(BLOCK_TYPES.STONE_BRICK), 2);

  assert.equal(inv.craft('glass'), true);
  assert.equal(inv.get(BLOCK_TYPES.GLASS), 2);

  assert.equal(inv.craft('sapling'), true);
  assert.equal(inv.get(BLOCK_TYPES.SAPLING), 1);
  assert.equal(inv.craft('sapling'), false);
});

test('world diff round-trip and sapling growth mutate deterministic terrain cleanly', () => {
  const world = new VoxelWorldData('diff-seed', { size: 24, maxHeight: 24, waterLevel: 7 });
  const spawn = world.findSpawn();
  const groundY = Math.round(spawn.y - 0.5);

  world.set(spawn.x, groundY + 1, spawn.z, BLOCK_TYPES.LANTERN);
  world.remove(spawn.x, groundY, spawn.z);
  const diff = world.exportDiff();
  assert.equal(diff[blockKey(spawn.x, groundY + 1, spawn.z)], BLOCK_TYPES.LANTERN);
  assert.equal(diff[blockKey(spawn.x, groundY, spawn.z)], null);

  const restored = new VoxelWorldData('diff-seed', { size: 24, maxHeight: 24, waterLevel: 7 });
  restored.applyDiff(diff);
  assert.equal(restored.get(spawn.x, groundY + 1, spawn.z), BLOCK_TYPES.LANTERN);
  assert.equal(restored.get(spawn.x, groundY, spawn.z), undefined);

  // Sapling growth
  const treeWorld = new VoxelWorldData('tree-seed', { size: 24, maxHeight: 24, waterLevel: 7 });
  const tSpawn = treeWorld.findSpawn();
  const tGround = Math.round(tSpawn.y - 0.5);
  treeWorld.set(tSpawn.x, tGround, tSpawn.z, BLOCK_TYPES.GRASS);
  treeWorld.set(tSpawn.x, tGround + 1, tSpawn.z, BLOCK_TYPES.SAPLING);
  assert.equal(treeWorld.growTreeAt(tSpawn.x, tGround + 1, tSpawn.z), true);
  assert.equal(treeWorld.get(tSpawn.x, tGround + 1, tSpawn.z), BLOCK_TYPES.LOG);
});

test('storage helpers persist and validate per-seed world saves and settings', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };

  assert.equal(
    saveWorldState(
      'LUMA-99',
      {
        diff: { '0,10,0': BLOCK_TYPES.LANTERN },
        inventory: { [BLOCK_TYPES.LANTERN]: 3, invalid: 5 },
        hotbar: [...HOTBAR_TYPES],
        player: { x: 1, y: 10.5, z: -2, yaw: 0.4, pitch: -0.1 },
        phase: 0.72,
      },
      mockStorage,
    ),
    true,
  );

  const loaded = loadWorldState('LUMA-99', mockStorage);
  assert.equal(loaded.seed, 'LUMA-99');
  assert.equal(loaded.diff['0,10,0'], BLOCK_TYPES.LANTERN);
  assert.equal(loaded.inventory[BLOCK_TYPES.LANTERN], 3);
  assert.equal(loaded.inventory.invalid, undefined);
  assert.equal(loaded.player.x, 1);
  assert.ok(Math.abs(loaded.phase - 0.72) < 1e-9);

  assert.equal(clearWorldState('LUMA-99', mockStorage), true);
  assert.equal(loadWorldState('LUMA-99', mockStorage), null);

  assert.equal(saveSettings({ muted: true, sensitivity: 1.5, creativeMode: true, worldSize: 128 }, mockStorage), true);
  const settings = loadSettings(mockStorage);
  assert.equal(settings.muted, true);
  assert.equal(settings.sensitivity, 1.5);
  assert.equal(settings.creativeMode, true);
  assert.equal(settings.worldSize, 128);
});

test('vast 96x96 archipelago generates snow peaks, pines, landmarks, flora, and fast column summaries', () => {
  const world = new VoxelWorldData('AURORA-1847', { size: 96, maxHeight: 36, waterLevel: 8 });
  const counts = world.getBlockCounts();

  assert.ok(counts[BLOCK_TYPES.GRASS] > 500);
  assert.ok(counts[BLOCK_TYPES.WATER] > 1000);
  assert.ok(counts[BLOCK_TYPES.PINE_LEAVES] > 20, 'expected alpine pines');
  assert.ok(counts[BLOCK_TYPES.LANTERN] >= 2, 'expected lantern shrine landmarks');
  assert.ok(counts[BLOCK_TYPES.COBBLESTONE] > 10, 'expected rocky cliffs and shrines');
  assert.ok(counts[BLOCK_TYPES.FLOWER] > 5, 'expected meadow wildflowers');
  assert.ok(counts[BLOCK_TYPES.GLOW_SHROOM] > 3, 'expected glow shrooms');

  const spawn = world.findSpawn();
  assert.equal(collidesAt(world, spawn), false);
  const summary = world.getColumnSummary(spawn.x, spawn.z);
  assert.equal(summary.y, Math.round(spawn.y - 0.5));
  assert.equal(typeof summary.type, 'string');
});

test('new archipelago recipes craft glow lanterns and refined masonry', () => {
  assert.ok(RECIPES.length >= 7);
  const inv = new Inventory({
    [BLOCK_TYPES.PLANKS]: 1,
    [BLOCK_TYPES.GLOW_SHROOM]: 1,
    [BLOCK_TYPES.COBBLESTONE]: 2,
  });

  assert.equal(inv.craft('shroom_lantern'), true);
  assert.equal(inv.get(BLOCK_TYPES.LANTERN), 3);
  assert.equal(inv.craft('cobble_brick'), true);
  assert.equal(inv.get(BLOCK_TYPES.STONE_BRICK), 2);
});
