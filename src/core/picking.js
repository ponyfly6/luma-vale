// Walk the cells crossed by a unit ray. Voxel centers are at integer coordinates.
export function pickVoxel(world, ray, near, far) {
  const cell = {};
  const step = {};
  const next = {};
  const stride = {};
  const axes = ['x', 'y', 'z'];

  for (const axis of axes) {
    const origin = ray.origin[axis];
    const direction = ray.direction[axis];
    step[axis] = Math.sign(direction);
    // On a boundary, let the first crossing enter the forward cell at distance zero.
    cell[axis] = direction > 0 ? Math.ceil(origin - 0.5) : Math.floor(origin + 0.5);
    stride[axis] = direction === 0 ? Infinity : Math.abs(1 / direction);
    next[axis] = direction === 0
      ? Infinity
      : (cell[axis] + 0.5 * step[axis] - origin) / direction;
  }

  while (true) {
    const distance = Math.min(next.x, next.y, next.z);
    if (!Number.isFinite(distance) || distance > far) return null;

    // Edge and corner crossings enter one cell, even when several axes change.
    const face = next.x === distance ? 'x' : next.y === distance ? 'y' : 'z';
    for (const axis of axes) {
      if (next[axis] !== distance) continue;
      cell[axis] += step[axis];
      next[axis] += stride[axis];
    }

    if (distance < near) continue;
    const { x, y, z } = cell;
    const type = world.get(x, y, z);
    if (!type || type === 'water' || !world.isExposed(x, y, z)) continue;

    const normal = { x: 0, y: 0, z: 0 };
    normal[face] = -step[face];
    return { block: { x, y, z, type }, normal, distance: Math.abs(distance) };
  }
}
