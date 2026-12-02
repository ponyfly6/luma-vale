export const BLOCK_TYPES = Object.freeze({
  GRASS: 'grass',
  DIRT: 'dirt',
  STONE: 'stone',
  SAND: 'sand',
  WATER: 'water',
  LOG: 'log',
  LEAVES: 'leaves',
  PLANKS: 'planks',
  STONE_BRICK: 'stone_brick',
  GLASS: 'glass',
  LANTERN: 'lantern',
  SAPLING: 'sapling',
  COBBLESTONE: 'cobblestone',
  SNOW: 'snow',
  PINE_LEAVES: 'pine_leaves',
  FLOWER: 'flower',
  GLOW_SHROOM: 'glow_shroom',
});

function blockDefinition(type, label, color, options = {}) {
  return Object.freeze({
    type,
    label,
    color,
    solid: options.solid ?? true,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    emissive: options.emissive ?? null,
    emissiveIntensity: options.emissiveIntensity ?? 0,
    lightColor: options.lightColor ?? null,
    soundGroup: options.soundGroup ?? 'stone',
    alphaTest: options.alphaTest ?? 0,
  });
}

export const BLOCK_DEFS = Object.freeze({
  [BLOCK_TYPES.GRASS]: blockDefinition(BLOCK_TYPES.GRASS, 'Grass', '#68a84f', {
    soundGroup: 'grass',
  }),
  [BLOCK_TYPES.DIRT]: blockDefinition(BLOCK_TYPES.DIRT, 'Dirt', '#8a5a36', {
    soundGroup: 'dirt',
  }),
  [BLOCK_TYPES.STONE]: blockDefinition(BLOCK_TYPES.STONE, 'Stone', '#7b8188', {
    soundGroup: 'stone',
  }),
  [BLOCK_TYPES.SAND]: blockDefinition(BLOCK_TYPES.SAND, 'Sand', '#d9c27a', {
    soundGroup: 'sand',
  }),
  [BLOCK_TYPES.WATER]: blockDefinition(BLOCK_TYPES.WATER, 'Water', '#3f8fd2', {
    solid: false,
    transparent: true,
    opacity: 0.64,
    soundGroup: 'water',
  }),
  [BLOCK_TYPES.LOG]: blockDefinition(BLOCK_TYPES.LOG, 'Log', '#765038', {
    soundGroup: 'wood',
  }),
  [BLOCK_TYPES.LEAVES]: blockDefinition(BLOCK_TYPES.LEAVES, 'Leaves', '#3f7f42', {
    solid: false,
    transparent: true,
    opacity: 1,
    alphaTest: 0.45,
    soundGroup: 'leaves',
  }),
  [BLOCK_TYPES.PLANKS]: blockDefinition(BLOCK_TYPES.PLANKS, 'Planks', '#b88755', {
    soundGroup: 'wood',
  }),
  [BLOCK_TYPES.STONE_BRICK]: blockDefinition(BLOCK_TYPES.STONE_BRICK, 'Stone Brick', '#8b9198', {
    soundGroup: 'stone',
  }),
  [BLOCK_TYPES.GLASS]: blockDefinition(BLOCK_TYPES.GLASS, 'Glass', '#b7e6ee', {
    solid: true,
    transparent: true,
    opacity: 0.42,
    soundGroup: 'glass',
  }),
  [BLOCK_TYPES.LANTERN]: blockDefinition(BLOCK_TYPES.LANTERN, 'Lantern', '#f4c762', {
    solid: true,
    emissive: '#ffbe4f',
    emissiveIntensity: 0.85,
    lightColor: '#ffd485',
    soundGroup: 'wood',
  }),
  [BLOCK_TYPES.SAPLING]: blockDefinition(BLOCK_TYPES.SAPLING, 'Sapling', '#73c654', {
    solid: false,
    transparent: true,
    opacity: 1,
    alphaTest: 0.45,
    soundGroup: 'leaves',
  }),
  [BLOCK_TYPES.COBBLESTONE]: blockDefinition(BLOCK_TYPES.COBBLESTONE, 'Cobblestone', '#767e79', {
    soundGroup: 'stone',
  }),
  [BLOCK_TYPES.SNOW]: blockDefinition(BLOCK_TYPES.SNOW, 'Snow', '#edf5fb', {
    soundGroup: 'sand',
  }),
  [BLOCK_TYPES.PINE_LEAVES]: blockDefinition(BLOCK_TYPES.PINE_LEAVES, 'Pine Needles', '#2f6b45', {
    solid: false,
    transparent: true,
    alphaTest: 0.45,
    soundGroup: 'leaves',
  }),
  [BLOCK_TYPES.FLOWER]: blockDefinition(BLOCK_TYPES.FLOWER, 'Wildflower', '#f28599', {
    solid: false,
    transparent: true,
    alphaTest: 0.45,
    soundGroup: 'leaves',
  }),
  [BLOCK_TYPES.GLOW_SHROOM]: blockDefinition(BLOCK_TYPES.GLOW_SHROOM, 'Glow Shroom', '#74f0c5', {
    solid: false,
    transparent: true,
    alphaTest: 0.45,
    emissive: '#58f2be',
    emissiveIntensity: 0.8,
    lightColor: '#7ef7d4',
    soundGroup: 'leaves',
  }),
});

export const HOTBAR_TYPES = Object.freeze([
  BLOCK_TYPES.GRASS,
  BLOCK_TYPES.DIRT,
  BLOCK_TYPES.STONE,
  BLOCK_TYPES.SAND,
  BLOCK_TYPES.PLANKS,
  BLOCK_TYPES.LOG,
  BLOCK_TYPES.LEAVES,
  BLOCK_TYPES.STONE_BRICK,
  BLOCK_TYPES.LANTERN,
]);
