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

const TYPE_LIST = Object.freeze([undefined, ...Object.values(BLOCK_TYPES)]);
const TYPE_TO_ID = new Map(TYPE_LIST.map((type, id) => [type, id]));
const ID_IS_SOLID = Uint8Array.from(TYPE_LIST, (type) => (type && BLOCK_DEFS[type]?.solid ? 1 : 0));
const ID_IS_TRANSPARENT = Uint8Array.from(TYPE_LIST, (type) => (
  !type || BLOCK_DEFS[type]?.transparent ? 1 : 0
));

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

// Horizontal distances here are fractions of the world's half-width, so the
// channels between islands stay navigable as the map gets larger.
function archipelagoLayout(seed, halfSize, waterLevel, maxHeight) {
  const random = createRng(seed);
  const rotation = random() * Math.PI * 2;
  const axisX = Math.cos(rotation);
  const axisZ = Math.sin(rotation);
  const bayPhase = random() * Math.PI * 2;
  const count = halfSize >= 32 ? 2 + Math.floor(random() * 3) : 0;
  const islets = [];
  for (let i = 0; i < count; i += 1) {
    const angle = rotation + (i + random() * 0.25) * Math.PI * 2 / count;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const distance = 0.81 / Math.max(Math.abs(dx), Math.abs(dz));
    islets.push({ x: dx * distance, z: dz * distance, radius: 0.13 + random() * 0.045 });
  }

  function heightAt(x, z) {
    const u = (x + 0.5) / halfSize;
    const v = (z + 0.5) / halfSize;
    const angle = Math.atan2(v, u);
    const roughness = fbm2D(u * 4, v * 4, seed) - 0.5;
    const coast = 0.6 + 0.08 * Math.sin(3 * angle + bayPhase)
      + 0.05 * Math.sin(5 * angle - rotation) + roughness * 0.17;
    let inland = coast - Math.hypot(u, v);
    for (const islet of islets) {
      const shore = islet.radius + roughness * 0.06 - Math.hypot(u - islet.x, v - islet.z);
      // Cut a tidal channel even where a mainland headland points at the islet.
      inland = Math.max(Math.min(inland, -shore - 0.15), shore);
    }

    // A broken ridge sits inland. Lower shoulders taper into meadows and
    // shallow sand shelves before dropping off into the channels.
    const along = u * axisX + v * axisZ;
    const across = v * axisX - u * axisZ;
    const ridge = Math.max(
      0,
      1 - Math.hypot((along - 0.19) / 0.28, (across + roughness * 0.11) / 0.21),
      0.85 - Math.hypot((along + 0.16) / 0.31, (across - 0.07) / 0.19),
    );
    const relief = maxHeight - waterLevel - 3;
    const hills = clamp(inland * 2.8, 0, 1) * (0.32 + roughness * 0.38);
    const depth = Math.min(0, inland) * Math.max(18, waterLevel * 3);
    return clamp(Math.floor(waterLevel + 0.65 + depth + relief * (hills + ridge * 0.8)), 1, maxHeight - 3);
  }

  return { heightAt, islets };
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
    this.grid = new Uint8Array(size * size * maxHeight);
    this.#columnTops = new Int32Array(size * size).fill(-1);

    this.#generate();
    this.#baselineGrid = new Uint8Array(this.grid);
  }

  #baselineGrid;
  #columnTops;

  #index(x, y, z) {
    return (x + this.halfSize) + this.size * ((z + this.halfSize) + this.size * y);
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
    return TYPE_LIST[this.grid[this.#index(x, y, z)]];
  }

  set(x, y, z, type) {
    const id = TYPE_TO_ID.get(type);
    if (
      !this.inBounds(x, z)
      || !isIntegerCell(y)
      || y < 0
      || y >= this.maxHeight
      || !id
    ) {
      return false;
    }

    this.grid[this.#index(x, y, z)] = id;
    this.blocks.set(blockKey(x, y, z), type);
    const column = this.#index(x, 0, z);
    if (y > this.#columnTops[column]) this.#columnTops[column] = y;
    return true;
  }

  remove(x, y, z) {
    if (!this.inBounds(x, z) || !isIntegerCell(y) || y < 0 || y >= this.maxHeight) {
      return false;
    }
    const index = this.#index(x, y, z);
    if (this.grid[index] === 0) return false;
    this.grid[index] = 0;
    const column = this.#index(x, 0, z);
    if (y === this.#columnTops[column]) {
      let top = y - 1;
      while (top >= 0 && !this.grid[column + top * this.size * this.size]) top -= 1;
      this.#columnTops[column] = top;
    }
    return this.blocks.delete(blockKey(x, y, z));
  }

  isSolid(x, y, z) {
    if (!this.inBounds(x, z) || !isIntegerCell(y) || y < 0 || y >= this.maxHeight) {
      return false;
    }
    return ID_IS_SOLID[this.grid[this.#index(x, y, z)]] === 1;
  }

  isExposed(x, y, z) {
    if (!this.inBounds(x, z) || !isIntegerCell(y) || y < 0 || y >= this.maxHeight) {
      return false;
    }
    const id = this.grid[this.#index(x, y, z)];
    if (id === 0) return false;

    const min = -this.halfSize;
    const max = this.halfSize - 1;
    const maxY = this.maxHeight - 1;
    const strideZ = this.size;
    const strideY = this.size * this.size;
    const idx = this.#index(x, y, z);

    // +x
    if (x === max) return true;
    let n = this.grid[idx + 1];
    if (n === 0 || (n !== id && ID_IS_TRANSPARENT[n] === 1)) return true;

    // -x
    if (x === min) return true;
    n = this.grid[idx - 1];
    if (n === 0 || (n !== id && ID_IS_TRANSPARENT[n] === 1)) return true;

    // +y
    if (y === maxY) return true;
    n = this.grid[idx + strideY];
    if (n === 0 || (n !== id && ID_IS_TRANSPARENT[n] === 1)) return true;

    // -y
    if (y === 0) return true;
    n = this.grid[idx - strideY];
    if (n === 0 || (n !== id && ID_IS_TRANSPARENT[n] === 1)) return true;

    // +z
    if (z === max) return true;
    n = this.grid[idx + strideZ];
    if (n === 0 || (n !== id && ID_IS_TRANSPARENT[n] === 1)) return true;

    // -z
    if (z === min) return true;
    n = this.grid[idx - strideZ];
    if (n === 0 || (n !== id && ID_IS_TRANSPARENT[n] === 1)) return true;

    return false;
  }

  getSurfaceY(x, z, { includeWater = false } = {}) {
    if (!this.inBounds(x, z)) return -1;
    const waterId = TYPE_TO_ID.get(BLOCK_TYPES.WATER);
    const base = (x + this.halfSize) + this.size * (z + this.halfSize);
    const strideY = this.size * this.size;

    if (includeWater) return this.#columnTops[base];
    for (let y = this.#columnTops[base]; y >= 0; y -= 1) {
      const id = this.grid[base + y * strideY];
      if (id !== 0 && id !== waterId) return y;
    }

    return -1;
  }

  getColumnSummary(x, z) {
    const y = this.getSurfaceY(x, z, { includeWater: true });
    return { y, type: this.get(x, y, z) };
  }

  findSpawn() {
    let best;
    let bestScore = Infinity;

    for (let x = -this.halfSize; x < this.halfSize; x += 1) {
      for (let z = -this.halfSize; z < this.halfSize; z += 1) {
        const { y: groundY, type: groundType } = this.getColumnSummary(x, z);
        if (
          groundY <= this.waterLevel
          || !TERRAIN_BLOCKS.has(groundType)
          || groundY + 2 >= this.maxHeight
        ) {
          continue;
        }

        const grassPenalty = groundType === BLOCK_TYPES.GRASS ? 0 : this.size * this.size;
        let slopePenalty = 0;
        if (this.size >= 64) {
          for (let dz = -4; dz <= 1; dz += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              if (!this.inBounds(x + dx, z + dz)) {
                slopePenalty += 40;
                continue;
              }
              const ny = this.getSurfaceY(x + dx, z + dz, { includeWater: false });
              const diff = groundY - ny;
              if (diff > 0) slopePenalty += diff * 32;
              else if (diff < -2) slopePenalty += (-diff - 2) * 18;
            }
          }
        }
        const score = grassPenalty + slopePenalty + x * x + z * z;
        if (score < bestScore) {
          bestScore = score;
          best = { x, y: groundY + 0.5, z };
        }
      }
    }

    if (!best) {
      throw new Error('Generated world has no safe dry spawn');
    }

    return best;
  }

  getBlockCounts() {
    const counts = Object.fromEntries(Object.values(BLOCK_TYPES).map((type) => [type, 0]));
    for (let index = 0; index < this.grid.length; index += 1) {
      const id = this.grid[index];
      if (id !== 0) {
        const type = TYPE_LIST[id];
        counts[type] = (counts[type] ?? 0) + 1;
      }
    }
    return counts;
  }

  exportDiff() {
    const diff = {};
    const size = this.size;
    const half = this.halfSize;
    const strideY = size * size;

    for (let index = 0; index < this.grid.length; index += 1) {
      const current = this.grid[index];
      if (current === this.#baselineGrid[index]) continue;

      const y = Math.floor(index / strideY);
      const rem = index - y * strideY;
      const z = Math.floor(rem / size) - half;
      const x = (rem % size) - half;
      diff[blockKey(x, y, z)] = current === 0 ? null : TYPE_LIST[current];
    }

    return diff;
  }

  applyDiff(diff) {
    if (!diff || typeof diff !== 'object') return 0;
    let applied = 0;
    for (const [key, value] of Object.entries(diff)) {
      let coords;
      try {
        coords = parseBlockKey(key);
      } catch {
        continue;
      }
      if (value === null || value === '' || value === 'air') {
        if (this.remove(coords.x, coords.y, coords.z)) applied += 1;
      } else if (BLOCK_DEFS[value]) {
        if (this.set(coords.x, coords.y, coords.z, value)) applied += 1;
      }
    }
    return applied;
  }

  growTreeAt(x, saplingY, z, seed = `${this.seed}:grow:${x},${saplingY},${z}`) {
    if (!this.inBounds(x, z) || saplingY < 1 || saplingY + 5 >= this.maxHeight) {
      return false;
    }
    const groundType = this.get(x, saplingY - 1, z);
    if (groundType !== BLOCK_TYPES.GRASS && groundType !== BLOCK_TYPES.DIRT) {
      return false;
    }
    if (this.get(x, saplingY, z) !== BLOCK_TYPES.SAPLING) {
      return false;
    }

    const random = createRng(seed);
    this.remove(x, saplingY, z);
    this.#placeTree(x, saplingY - 1, z, random);
    return true;
  }

  #generate() {
    const terrainSeed = `${hashSeed(this.seed)}:terrain`;
    const layout = this.size >= 64 || this.maxHeight >= 30
      ? archipelagoLayout(terrainSeed, this.halfSize, this.waterLevel, this.maxHeight)
      : null;
    const heights = new Int32Array(this.size * this.size);
    for (let x = -this.halfSize; x < this.halfSize; x += 1) {
      for (let z = -this.halfSize; z < this.halfSize; z += 1) {
        const y = layout ? layout.heightAt(x, z) : this.#smallIslandHeight(x, z, terrainSeed);
        heights[this.#index(x, 0, z)] = x === 0 && z === 0 ? Math.max(y, this.waterLevel + 1) : y;
      }
    }

    const dryLand = [];
    for (let x = -this.halfSize; x < this.halfSize; x += 1) {
      for (let z = -this.halfSize; z < this.halfSize; z += 1) {
        const column = this.#index(x, 0, z);
        const y = heights[column];
        let surface = BLOCK_TYPES.GRASS;
        if (y <= this.waterLevel + 1) {
          surface = BLOCK_TYPES.SAND;
        } else if (layout) {
          const lowestNeighbor = Math.min(
            x > -this.halfSize ? heights[column - 1] : y,
            x < this.halfSize - 1 ? heights[column + 1] : y,
            z > -this.halfSize ? heights[column - this.size] : y,
            z < this.halfSize - 1 ? heights[column + this.size] : y,
          );
          if (this.maxHeight >= 30 && y >= this.maxHeight - 10 && y > this.waterLevel + 3) {
            surface = BLOCK_TYPES.SNOW;
          } else if (y - lowestNeighbor >= 2) {
            surface = fbm2D(x * 0.23, z * 0.23, terrainSeed) > 0.5
              ? BLOCK_TYPES.COBBLESTONE : BLOCK_TYPES.STONE;
          }
        }

        for (let layer = 0; layer <= y; layer += 1) {
          let type = BLOCK_TYPES.STONE;
          if (layer === y) type = surface;
          else if (surface === BLOCK_TYPES.SAND && layer >= y - 2) type = BLOCK_TYPES.SAND;
          else if (surface === BLOCK_TYPES.GRASS && layer >= y - 3) type = BLOCK_TYPES.DIRT;
          this.set(x, layer, z, type);
        }
        for (let layer = y + 1; layer <= this.waterLevel; layer += 1) {
          this.set(x, layer, z, BLOCK_TYPES.WATER);
        }
        if (y > this.waterLevel) dryLand.push({ x, y, z, surface });
      }
    }

    const spawn = this.findSpawn();
    const shrines = this.size >= 64 ? this.#placeShrines(layout.islets, dryLand, spawn) : [];
    this.#generateTrees(dryLand, spawn, shrines);
    this.#scatterFlora(dryLand, spawn);
  }

  #smallIslandHeight(x, z, seed) {
    const radius = Math.hypot(x + 0.5, z + 0.5) / (this.halfSize * 0.96);
    const island = Math.max(0, 1 - Math.pow(radius, 1.65));
    const hills = fbm2D(x * 0.055, z * 0.055, seed);
    const detail = fbm2D(x * 0.16, z * 0.16, `${seed}:detail`);
    const height = 2 + island * (9 + hills * 6) + (detail - 0.5) * island * 2.5;
    const maximum = Math.max(this.waterLevel + 1, this.maxHeight - 7);
    return clamp(Math.floor(height), 1, maximum);
  }

  #placeShrines(islets, dryLand, spawn) {
    const shrines = [];
    // One high overlook on the main island, then one on each of several islets.
    for (const focus of [{ x: 0, z: 0 }, ...islets.slice(1)]) {
      let site;
      let bestScore = -Infinity;
      for (const cell of dryLand) {
        if (cell.y + 3 >= this.maxHeight || (cell.x === spawn.x && cell.z === spawn.z)) continue;
        if (shrines.some(({ x, z }) => Math.hypot(x - cell.x, z - cell.z) < 5)) continue;
        const distance = Math.hypot(cell.x - focus.x * this.halfSize, cell.z - focus.z * this.halfSize);
        if (distance > this.halfSize * 0.3) continue;
        const score = cell.y - distance * 0.35;
        if (score > bestScore) {
          site = cell;
          bestScore = score;
        }
      }
      if (!site) continue;
      const { x, y, z } = site;
      this.set(x, y + 1, z, BLOCK_TYPES.COBBLESTONE);
      this.set(x, y + 2, z, BLOCK_TYPES.STONE_BRICK);
      this.set(x, y + 3, z, BLOCK_TYPES.LANTERN);
      shrines.push(site);
    }
    return shrines;
  }

  #generateTrees(dryLand, spawn, shrines) {
    const random = createRng(`${hashSeed(this.seed)}:trees`);
    const pineLine = this.waterLevel + Math.max(4, (this.maxHeight - this.waterLevel) * 0.28);
    const candidates = [];
    for (const { x, y, z, surface } of dryLand) {
      const pine = (this.size >= 64 || this.maxHeight >= 30) && y >= pineLine;
      if (surface !== BLOCK_TYPES.GRASS || y + (pine ? 7 : 5) >= this.maxHeight) continue;
      if (!this.inBounds(x - 2, z - 2) || !this.inBounds(x + 2, z + 2)) continue;
      if (Math.abs(x - spawn.x) <= 2 && Math.abs(z - spawn.z) <= 2) continue;
      if (shrines.some((site) => Math.hypot(site.x - x, site.z - z) < 4)) continue;
      candidates.push({ x, y, z, pine, order: random() });
    }
    const target = Math.max(3, Math.round(dryLand.length / 85));
    // Reserve part of the forest for the smaller band of upland habitat.
    const pineTarget = Math.ceil(target / 4);
    candidates.sort((left, right) => Number(right.pine) - Number(left.pine) || left.order - right.order);
    const selected = [];
    for (const tree of candidates) {
      if (tree.pine && selected.length >= pineTarget) continue;
      if (selected.some(({ x, z }) => (x - tree.x) ** 2 + (z - tree.z) ** 2 < 16)) continue;
      if (tree.pine) this.#placePine(tree.x, tree.y, tree.z, random);
      else this.#placeTree(tree.x, tree.y, tree.z, random);
      selected.push(tree);
      if (selected.length >= target) break;
    }
  }

  #placePine(x, groundY, z, random) {
    const top = groundY + 5 + Math.floor(random() * 2);
    for (let y = groundY + 1; y <= top; y += 1) this.set(x, y, z, BLOCK_TYPES.LOG);
    for (let y = groundY + 2; y <= top + 1; y += 1) {
      const radius = Math.ceil((top + 1 - y) / 3);
      for (let dx = -radius; dx <= radius; dx += 1) {
        for (let dz = -radius; dz <= radius; dz += 1) {
          if (dx * dx + dz * dz > radius * radius) continue;
          if (this.get(x + dx, y, z + dz) === undefined) {
            this.set(x + dx, y, z + dz, BLOCK_TYPES.PINE_LEAVES);
          }
        }
      }
    }
  }

  #scatterFlora(dryLand, spawn) {
    const random = createRng(`${hashSeed(this.seed)}:flora`);
    for (const { x, y, z, surface } of dryLand) {
      if ((x === spawn.x && z === spawn.z) || this.get(x, y + 1, z)) continue;
      const { type } = this.getColumnSummary(x, z);
      const shade = type === BLOCK_TYPES.LEAVES || type === BLOCK_TYPES.PINE_LEAVES;
      if (shade || surface === BLOCK_TYPES.SAND) {
        if (random() < 0.055) this.set(x, y + 1, z, BLOCK_TYPES.GLOW_SHROOM);
      } else if (surface === BLOCK_TYPES.GRASS && random() < 0.045) {
        this.set(x, y + 1, z, BLOCK_TYPES.FLOWER);
      }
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
}
