export const DEFAULT_PLAYER_SIZE = Object.freeze({ radius: 0.32, height: 1.78 });

export function playerAABB(position, size = DEFAULT_PLAYER_SIZE) {
  const radius = size.radius ?? DEFAULT_PLAYER_SIZE.radius;
  const height = size.height ?? DEFAULT_PLAYER_SIZE.height;

  return {
    minX: position.x - radius,
    maxX: position.x + radius,
    minY: position.y,
    maxY: position.y + height,
    minZ: position.z - radius,
    maxZ: position.z + radius,
  };
}

export function aabbIntersectsBlock(aabb, x, y, z) {
  return aabb.maxX > x - 0.5
    && aabb.minX < x + 0.5
    && aabb.maxY > y - 0.5
    && aabb.minY < y + 0.5
    && aabb.maxZ > z - 0.5
    && aabb.minZ < z + 0.5;
}

export function collidesAt(world, position, size = DEFAULT_PLAYER_SIZE) {
  const aabb = playerAABB(position, size);
  const minimumX = Math.ceil(aabb.minX - 0.5);
  const maximumX = Math.floor(aabb.maxX + 0.5);
  const minimumY = Math.ceil(aabb.minY - 0.5);
  const maximumY = Math.floor(aabb.maxY + 0.5);
  const minimumZ = Math.ceil(aabb.minZ - 0.5);
  const maximumZ = Math.floor(aabb.maxZ + 0.5);

  for (let x = minimumX; x <= maximumX; x += 1) {
    for (let y = minimumY; y <= maximumY; y += 1) {
      for (let z = minimumZ; z <= maximumZ; z += 1) {
        if (world.isSolid(x, y, z) && aabbIntersectsBlock(aabb, x, y, z)) return true;
      }
    }
  }

  return false;
}

export function canPlaceBlock(
  world,
  x,
  y,
  z,
  playerPosition,
  size = DEFAULT_PLAYER_SIZE,
) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) return false;
  if (!world.inBounds(x, z) || y < 0) return false;
  if (Number.isInteger(world.maxHeight) && y >= world.maxHeight) return false;
  if (world.get(x, y, z) !== undefined) return false;

  return !aabbIntersectsBlock(playerAABB(playerPosition, size), x, y, z);
}
