export const BLOCK_TYPES = Object.freeze({
  GRASS: 'grass',
  DIRT: 'dirt',
  STONE: 'stone',
  SAND: 'sand',
  WATER: 'water',
  LOG: 'log',
  LEAVES: 'leaves',
  PLANKS: 'planks',
});

function blockDefinition(type, label, color, options = {}) {
  return Object.freeze({
    type,
    label,
    color,
    solid: options.solid ?? true,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
  });
}

export const BLOCK_DEFS = Object.freeze({
  [BLOCK_TYPES.GRASS]: blockDefinition(BLOCK_TYPES.GRASS, 'Grass', '#68a84f'),
  [BLOCK_TYPES.DIRT]: blockDefinition(BLOCK_TYPES.DIRT, 'Dirt', '#8a5a36'),
  [BLOCK_TYPES.STONE]: blockDefinition(BLOCK_TYPES.STONE, 'Stone', '#7b8188'),
  [BLOCK_TYPES.SAND]: blockDefinition(BLOCK_TYPES.SAND, 'Sand', '#d9c27a'),
  [BLOCK_TYPES.WATER]: blockDefinition(BLOCK_TYPES.WATER, 'Water', '#3f8fd2', {
    solid: false,
    transparent: true,
    opacity: 0.62,
  }),
  [BLOCK_TYPES.LOG]: blockDefinition(BLOCK_TYPES.LOG, 'Log', '#765038'),
  [BLOCK_TYPES.LEAVES]: blockDefinition(BLOCK_TYPES.LEAVES, 'Leaves', '#3f7f42', {
    solid: false,
    transparent: true,
    opacity: 0.86,
  }),
  [BLOCK_TYPES.PLANKS]: blockDefinition(BLOCK_TYPES.PLANKS, 'Planks', '#b88755'),
});

export const HOTBAR_TYPES = Object.freeze([
  BLOCK_TYPES.GRASS,
  BLOCK_TYPES.DIRT,
  BLOCK_TYPES.STONE,
  BLOCK_TYPES.SAND,
  BLOCK_TYPES.PLANKS,
  BLOCK_TYPES.LOG,
  BLOCK_TYPES.LEAVES,
]);
