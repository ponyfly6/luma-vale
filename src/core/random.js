const UINT32_RANGE = 0x100000000;
const SEED_HASH_CACHE = new Map();
const MAX_SEED_CACHE = 256;

export function hashSeed(seed) {
  if (typeof seed === 'string' && SEED_HASH_CACHE.has(seed)) {
    return SEED_HASH_CACHE.get(seed);
  }

  const text = typeof seed === 'string' ? seed : JSON.stringify(seed) ?? String(seed);
  let hash = 0x811c9dc5;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  hash += hash << 13;
  hash ^= hash >>> 7;
  hash += hash << 3;
  hash ^= hash >>> 17;
  hash += hash << 5;
  const result = hash >>> 0;

  if (typeof seed === 'string') {
    if (SEED_HASH_CACHE.size >= MAX_SEED_CACHE) SEED_HASH_CACHE.clear();
    SEED_HASH_CACHE.set(seed, result);
  }

  return result;
}

export function createRng(seed) {
  let state = hashSeed(seed);

  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / UINT32_RANGE;
  };
}

function latticeValue(x, z, seedHash) {
  let value = seedHash;
  value ^= Math.imul(x, 0x27d4eb2d);
  value ^= Math.imul(z, 0x165667b1);
  value = Math.imul(value ^ (value >>> 15), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  value ^= value >>> 16;
  return (value >>> 0) / UINT32_RANGE;
}

function smoothstep(value) {
  return value * value * (3 - 2 * value);
}

function lerp(start, end, amount) {
  return start + (end - start) * amount;
}

export function valueNoise2D(x, z, seed) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const x1 = x0 + 1;
  const z1 = z0 + 1;
  const blendX = smoothstep(x - x0);
  const blendZ = smoothstep(z - z0);
  const seedHash = hashSeed(seed);

  const north = lerp(
    latticeValue(x0, z0, seedHash),
    latticeValue(x1, z0, seedHash),
    blendX,
  );
  const south = lerp(
    latticeValue(x0, z1, seedHash),
    latticeValue(x1, z1, seedHash),
    blendX,
  );

  return lerp(north, south, blendZ);
}

export function fbm2D(x, z, seed) {
  let total = 0;
  let amplitude = 1;
  let frequency = 1;
  let amplitudeTotal = 0;

  for (let octave = 0; octave < 4; octave += 1) {
    total += valueNoise2D(x * frequency, z * frequency, `${seed}:${octave}`) * amplitude;
    amplitudeTotal += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }

  return total / amplitudeTotal;
}
