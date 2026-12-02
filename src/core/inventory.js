import { BLOCK_DEFS, BLOCK_TYPES } from './blocks.js';

function validAmount(amount) {
  return Number.isInteger(amount) && amount > 0;
}

export const RECIPES = Object.freeze([
  Object.freeze({
    id: 'planks',
    title: 'Split timber',
    summary: '1 Log → 4 Planks',
    inputs: Object.freeze([{ type: BLOCK_TYPES.LOG, count: 1 }]),
    output: Object.freeze({ type: BLOCK_TYPES.PLANKS, count: 4 }),
  }),
  Object.freeze({
    id: 'lantern',
    title: 'Vale lantern',
    summary: '1 Planks + 1 Leaves → 2 Lanterns',
    inputs: Object.freeze([
      { type: BLOCK_TYPES.PLANKS, count: 1 },
      { type: BLOCK_TYPES.LEAVES, count: 1 },
    ]),
    output: Object.freeze({ type: BLOCK_TYPES.LANTERN, count: 2 }),
  }),
  Object.freeze({
    id: 'stone_brick',
    title: 'Cut masonry',
    summary: '2 Stone → 2 Stone Bricks',
    inputs: Object.freeze([{ type: BLOCK_TYPES.STONE, count: 2 }]),
    output: Object.freeze({ type: BLOCK_TYPES.STONE_BRICK, count: 2 }),
  }),
  Object.freeze({
    id: 'glass',
    title: 'Kiln glass',
    summary: '1 Sand → 2 Glass',
    inputs: Object.freeze([{ type: BLOCK_TYPES.SAND, count: 1 }]),
    output: Object.freeze({ type: BLOCK_TYPES.GLASS, count: 2 }),
  }),
  Object.freeze({
    id: 'sapling',
    title: 'Gather sprout',
    summary: '2 Leaves → 1 Sapling',
    inputs: Object.freeze([{ type: BLOCK_TYPES.LEAVES, count: 2 }]),
    output: Object.freeze({ type: BLOCK_TYPES.SAPLING, count: 1 }),
  }),
  Object.freeze({
    id: 'shroom_lantern',
    title: 'Glow lantern',
    summary: '1 Planks + 1 Glow Shroom → 3 Lanterns',
    inputs: Object.freeze([
      { type: BLOCK_TYPES.PLANKS, count: 1 },
      { type: BLOCK_TYPES.GLOW_SHROOM, count: 1 },
    ]),
    output: Object.freeze({ type: BLOCK_TYPES.LANTERN, count: 3 }),
  }),
  Object.freeze({
    id: 'cobble_brick',
    title: 'Refined masonry',
    summary: '2 Cobblestone → 2 Stone Bricks',
    inputs: Object.freeze([{ type: BLOCK_TYPES.COBBLESTONE, count: 2 }]),
    output: Object.freeze({ type: BLOCK_TYPES.STONE_BRICK, count: 2 }),
  }),
]);

export const RECIPE_BY_ID = Object.freeze(
  Object.fromEntries(RECIPES.map((recipe) => [recipe.id, recipe])),
);

export class Inventory {
  constructor(initialCounts = {}) {
    this.counts = Object.create(null);
    const entries = initialCounts instanceof Map
      ? initialCounts.entries()
      : Object.entries(initialCounts ?? {});

    for (const [type, count] of entries) {
      if (!BLOCK_DEFS[type] || !Number.isInteger(count) || count < 0) {
        throw new TypeError(`Invalid inventory entry for ${type}`);
      }
      this.counts[type] = count;
    }
  }

  get(type) {
    return this.counts[type] ?? 0;
  }

  add(type, amount = 1) {
    if (!BLOCK_DEFS[type]) throw new TypeError(`Unknown block type: ${type}`);
    if (!validAmount(amount)) throw new RangeError('amount must be a positive integer');

    this.counts[type] = this.get(type) + amount;
    return this.counts[type];
  }

  remove(type, amount = 1) {
    if (!BLOCK_DEFS[type] || !validAmount(amount) || !this.has(type, amount)) return false;

    this.counts[type] = this.get(type) - amount;
    return true;
  }

  has(type, amount = 1) {
    return BLOCK_DEFS[type] !== undefined && validAmount(amount) && this.get(type) >= amount;
  }

  canCraft(recipeId) {
    const recipe = RECIPE_BY_ID[recipeId];
    if (!recipe) return false;
    return recipe.inputs.every((input) => this.has(input.type, input.count));
  }

  craft(recipeId) {
    const recipe = RECIPE_BY_ID[recipeId];
    if (!recipe || !this.canCraft(recipeId)) return false;

    for (const input of recipe.inputs) {
      this.remove(input.type, input.count);
    }
    this.add(recipe.output.type, recipe.output.count);
    return true;
  }

  toJSON() {
    return { ...this.counts };
  }

  craftPlanks() {
    return this.craft('planks');
  }
}
