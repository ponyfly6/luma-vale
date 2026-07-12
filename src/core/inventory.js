import { BLOCK_DEFS, BLOCK_TYPES } from './blocks.js';

function validAmount(amount) {
  return Number.isInteger(amount) && amount > 0;
}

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

  toJSON() {
    return { ...this.counts };
  }

  craftPlanks() {
    if (!this.remove(BLOCK_TYPES.LOG, 1)) return false;
    this.add(BLOCK_TYPES.PLANKS, 4);
    return true;
  }
}
