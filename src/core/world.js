import { BLOCK_DEFS, BLOCK_TYPES } from './blocks.js';
import { createRng, fbm2D, hashSeed } from './random.js';

export function blockKey(x, y, z) {
  return `${x},${y},${z}`;
}

export function parseBlockKey(key) {
  const parts = String(key).split(',').map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isInteger(part))) {
    throw new TypeError(`Invalid block key: ${key}`);
  }
  return { x: parts[0], y: parts[1], z: parts[2] };
}

export const DIRECTIONS = Object.freeze([
  Object.freeze({ x: 1, y: 0, z: 0 }),
  Object.freeze({ x: -1, y: 0, z: 0 }),
  Object.freeze({ x: 0, y: 1, z: 0 }),
  Object.freeze({ x: 0, y: -1, z: 0 }),
  Object.freeze({ x: 0, y: 0, z: 1 }),
  Object.freeze({ x: 0, y: 0, z: -1 }),
]);

const TERRAIN_BLOCKS = new Set([
  BLOCK_TYPES.GRASS,
  BLOCK_TYPES.DIRT,
  BLOCK_TYPES.STONE,
  BLOCK_TYPES.SAND,
]);

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function isIntegerCell(value) {
  return Number.isInteger(value);
}

export class VoxelWorldData {
  constructor(seed, { size = 40, maxHeight = 24, waterLevel = 7 } = {}) {
    if (!Number.isInteger(size) || size < 8 || size % 2 !== 0) {
      throw new RangeError('size must be an even integer of at least 8');
    }
    if (!Number.isInteger(maxHeight) || maxHeight < 8) {
      throw new RangeError('maxHeight must be an integer of at least 8');
    }
    if (!Number.isInteger(waterLevel) || waterLevel < 1 || waterLevel >= maxHeight - 3) {
      throw new RangeError('waterLevel must leave room above and below the waterline');
    }

    this.seed = seed;
    this.size = size;
    this.halfSize = size / 2;
    this.maxHeight = maxHeight;
    this.waterLevel = waterLevel;
    this.blocks = new Map();

    this.#generate();
  }

  inBounds(x, z) {
    return isIntegerCell(x)
      && isIntegerCell(z)
      && x >= -this.halfSize
      && x < this.halfSize
      && z >= -this.halfSize
      && z < this.halfSize;
  }

  get(x, y, z) {
    if (!this.inBounds(x, z) || !isIntegerCell(y) || y < 0 || y >= this.maxHeight) {
      return undefined;
    }
    return this.blocks.get(blockKey(x, y, z));
  }

  set(x, y, z, type) {
    if (
      !this.inBounds(x, z)
      || !isIntegerCell(y)
      || y < 0
      || y >= this.maxHeight
      || !BLOCK_DEFS[type]
    ) {
      return false;
    }

    this.blocks.set(blockKey(x, y, z), type);
    return true;
  }

  remove(x, y, z) {
    if (!this.inBounds(x, z) || !isIntegerCell(y) || y < 0 || y >= this.maxHeight) {
      return false;
    }
    return this.blocks.delete(blockKey(x, y, z));
  }

  isSolid(x, y, z) {
    const type = this.get(x, y, z);
    return type ? BLOCK_DEFS[type]?.solid === true : false;
  }

  isExposed(x, y, z) {
    const type = this.get(x, y, z);
    if (!type) return false;

    return DIRECTIONS.some((direction) => {
      const neighbor = this.get(x + direction.x, y + direction.y, z + direction.z);
      if (!neighbor) return true;
      if (neighbor === type) return false;
      return BLOCK_DEFS[neighbor]?.transparent === true;
    });
  }

  getSurfaceY(x, z, { includeWater = false } = {}) {
    if (!this.inBounds(x, z)) return -1;

    for (let y = this.maxHeight - 1; y >= 0; y -= 1) {
      const type = this.get(x, y, z);
      if (type && (includeWater || type !== BLOCK_TYPES.WATER)) return y;
    }

    return -1;
  }

  findSpawn() {
    const candidates = [];

    for (let x = -this.halfSize; x < this.halfSize; x += 1) {
      for (let z = -this.halfSize; z < this.halfSize; z += 1) {
        const groundY = this.#terrainSurfaceY(x, z);
        const groundType = this.get(x, groundY, z);
        if (
          groundY <= this.waterLevel
          || !TERRAIN_BLOCKS.has(groundType)
          || !BLOCK_DEFS[groundType].solid
          || this.get(x, groundY + 1, z)
          || this.get(x, groundY + 2, z)
        ) {
          continue;
        }

        const grassPenalty = groundType === BLOCK_TYPES.GRASS ? 0 : this.size * this.size;
        candidates.push({ x, y: groundY + 0.5, z, score: grassPenalty + x * x + z * z });
      }
    }

    candidates.sort((left, right) => left.score - right.score || left.x - right.x || left.z - right.z);
    if (!candidates.length) {
      throw new Error('Generated world has no safe dry spawn');
    }

    const { x, y, z } = candidates[0];
    return { x, y, z };
  }

  getBlockCounts() {
    const counts = Object.fromEntries(Object.values(BLOCK_TYPES).map((type) => [type, 0]));
    for (const type of this.blocks.values()) {
      counts[type] = (counts[type] ?? 0) + 1;
    }
    return counts;
  }

  #generate() {
    const terrainSeed = `${hashSeed(this.seed)}:terrain`;
    const maximumGround = Math.max(this.waterLevel + 2, this.maxHeight - 7);
    const terrainHeights = new Map();

    for (let x = -this.halfSize; x < this.halfSize; x += 1) {
      for (let z = -this.halfSize; z < this.halfSize; z += 1) {
        const normalizedX = (x + 0.5) / (this.halfSize * 0.96);
        const normalizedZ = (z + 0.5) / (this.halfSize * 0.96);
        const radius = Math.hypot(normalizedX, normalizedZ);
        const island = Math.max(0, 1 - Math.pow(radius, 1.65));
        const broadHills = fbm2D(x * 0.055, z * 0.055, terrainSeed);
        const detail = fbm2D(x * 0.16, z * 0.16, `${terrainSeed}:detail`);
        const rawHeight = 2
          + island * (9 + broadHills * 6)
          + (detail - 0.5) * island * 2.5;
        const surfaceY = clamp(Math.floor(rawHeight), 1, maximumGround);
        terrainHeights.set(`${x},${z}`, surfaceY);

        const sandy = surfaceY <= this.waterLevel + 1;
        const soilDepth = sandy ? 2 : 3;
        for (let y = 0; y <= surfaceY; y += 1) {
          let type = BLOCK_TYPES.STONE;
          if (y === surfaceY) {
            type = sandy ? BLOCK_TYPES.SAND : BLOCK_TYPES.GRASS;
          } else if (y >= surfaceY - soilDepth) {
            type = sandy ? BLOCK_TYPES.SAND : BLOCK_TYPES.DIRT;
          }
          this.set(x, y, z, type);
        }

        for (let y = surfaceY + 1; y <= this.waterLevel; y += 1) {
          this.set(x, y, z, BLOCK_TYPES.WATER);
        }
      }
    }

    this.#generateTrees(terrainHeights);
  }

  #generateTrees(terrainHeights) {
    const random = createRng(`${hashSeed(this.seed)}:trees`);
    const candidates = [];

    for (let x = -this.halfSize + 2; x < this.halfSize - 2; x += 1) {
      for (let z = -this.halfSize + 2; z < this.halfSize - 2; z += 1) {
        const y = terrainHeights.get(`${x},${z}`);
        if (
          this.get(x, y, z) === BLOCK_TYPES.GRASS
          && y >= this.waterLevel + 2
          && y + 6 < this.maxHeight
        ) {
          candidates.push({ x, y, z, order: random() });
        }
      }
    }

    candidates.sort((left, right) => left.order - right.order);
    const targetTreeCount = clamp(Math.floor((this.size * this.size) / 300), 3, 8);
    const selected = [];

    for (const candidate of candidates) {
      const hasRoom = selected.every((tree) => (
        (tree.x - candidate.x) ** 2 + (tree.z - candidate.z) ** 2 >= 25
      ));
      if (!hasRoom) continue;
      selected.push(candidate);
      if (selected.length >= targetTreeCount) break;
    }

    if (selected.length < Math.min(3, targetTreeCount)) {
      for (const candidate of candidates) {
        if (selected.includes(candidate)) continue;
        const hasRoom = selected.every((tree) => (
          (tree.x - candidate.x) ** 2 + (tree.z - candidate.z) ** 2 >= 9
        ));
        if (!hasRoom) continue;
        selected.push(candidate);
        if (selected.length >= Math.min(3, targetTreeCount)) break;
      }
    }

    for (const tree of selected) {
      this.#placeTree(tree.x, tree.y, tree.z, random);
    }
  }

  #placeTree(x, groundY, z, random) {
    const trunkHeight = 3 + Math.floor(random() * 2);
    const topY = groundY + trunkHeight;

    for (let y = groundY + 1; y <= topY; y += 1) {
      this.set(x, y, z, BLOCK_TYPES.LOG);
    }

    for (let offsetY = -2; offsetY <= 1; offsetY += 1) {
      const radius = Math.abs(offsetY) === 2 || offsetY === 1 ? 1 : 2;
      for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
        for (let offsetZ = -radius; offsetZ <= radius; offsetZ += 1) {
          if (radius === 2 && Math.abs(offsetX) === 2 && Math.abs(offsetZ) === 2) continue;
          if (radius === 1 && offsetY === 1 && Math.abs(offsetX) + Math.abs(offsetZ) > 1) continue;

          const leafX = x + offsetX;
          const leafY = topY + offsetY;
          const leafZ = z + offsetZ;
          if (this.get(leafX, leafY, leafZ) === undefined) {
            this.set(leafX, leafY, leafZ, BLOCK_TYPES.LEAVES);
          }
        }
      }
    }
  }

  #terrainSurfaceY(x, z) {
    for (let y = this.maxHeight - 1; y >= 0; y -= 1) {
      const type = this.get(x, y, z);
      if (TERRAIN_BLOCKS.has(type)) return y;
    }
    return -1;
  }
}
