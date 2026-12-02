import { BLOCK_DEFS, HOTBAR_TYPES } from './blocks.js';

const WORLD_SAVE_PREFIX = 'luma-vale:world:v1:';
const SETTINGS_KEY = 'luma-vale:settings:v1';

export const DEFAULT_SETTINGS = Object.freeze({
  muted: false,
  sensitivity: 1,
  creativeMode: false,
  timePaused: false,
  worldSize: 96,
});

function validWorldSize(size) {
  return [64, 96, 128].includes(size) ? size : DEFAULT_SETTINGS.worldSize;
}

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function worldSaveKey(seed) {
  return `${WORLD_SAVE_PREFIX}${String(seed ?? '').trim()}`;
}

export function saveWorldState(seed, state, storage = defaultStorage()) {
  if (!storage || !seed || !state) return false;
  try {
    const payload = {
      version: 1,
      seed: String(seed),
      worldSize: validWorldSize(state.worldSize),
      savedAt: Date.now(),
      diff: state.diff ?? {},
      inventory: state.inventory ?? {},
      hotbar: Array.isArray(state.hotbar) ? state.hotbar : [...HOTBAR_TYPES],
      player: state.player
        ? {
          x: Number(state.player.x),
          y: Number(state.player.y),
          z: Number(state.player.z),
          yaw: Number(state.player.yaw ?? 0),
          pitch: Number(state.player.pitch ?? 0),
        }
        : null,
      phase: Number.isFinite(state.phase) ? state.phase : null,
    };
    storage.setItem(worldSaveKey(seed), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadWorldState(seed, storage = defaultStorage()) {
  if (!storage || !seed) return null;
  try {
    const raw = storage.getItem(worldSaveKey(seed));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1 || parsed.seed !== String(seed)) return null;

    const cleanInventory = {};
    if (parsed.inventory && typeof parsed.inventory === 'object') {
      for (const [type, count] of Object.entries(parsed.inventory)) {
        if (BLOCK_DEFS[type] && Number.isInteger(count) && count >= 0) {
          cleanInventory[type] = count;
        }
      }
    }

    const cleanHotbar = Array.isArray(parsed.hotbar)
      ? parsed.hotbar.filter((type) => Boolean(BLOCK_DEFS[type])).slice(0, 9)
      : [];

    const player = parsed.player
      && Number.isFinite(parsed.player.x)
      && Number.isFinite(parsed.player.y)
      && Number.isFinite(parsed.player.z)
      ? {
        x: parsed.player.x,
        y: parsed.player.y,
        z: parsed.player.z,
        yaw: Number.isFinite(parsed.player.yaw) ? parsed.player.yaw : 0,
        pitch: Number.isFinite(parsed.player.pitch) ? parsed.player.pitch : 0,
      }
      : null;

    return {
      version: 1,
      seed: parsed.seed,
      worldSize: validWorldSize(parsed.worldSize),
      savedAt: Number(parsed.savedAt) || 0,
      diff: parsed.diff && typeof parsed.diff === 'object' ? parsed.diff : {},
      inventory: cleanInventory,
      hotbar: cleanHotbar.length >= 7 ? cleanHotbar : [...HOTBAR_TYPES],
      player,
      phase: Number.isFinite(parsed.phase) ? ((parsed.phase % 1) + 1) % 1 : null,
    };
  } catch {
    return null;
  }
}

export function clearWorldState(seed, storage = defaultStorage()) {
  if (!storage || !seed) return false;
  try {
    storage.removeItem(worldSaveKey(seed));
    return true;
  } catch {
    return false;
  }
}

export function saveSettings(settings, storage = defaultStorage()) {
  if (!storage || !settings) return false;
  try {
    const clean = {
      muted: Boolean(settings.muted),
      sensitivity: Number.isFinite(Number(settings.sensitivity))
        ? Math.max(0.35, Math.min(2.2, Number(settings.sensitivity)))
        : DEFAULT_SETTINGS.sensitivity,
      creativeMode: Boolean(settings.creativeMode),
      timePaused: Boolean(settings.timePaused),
      worldSize: validWorldSize(settings.worldSize),
    };
    storage.setItem(SETTINGS_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

export function loadSettings(storage = defaultStorage()) {
  if (!storage) return { ...DEFAULT_SETTINGS };
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      muted: Boolean(parsed?.muted),
      sensitivity: Number.isFinite(Number(parsed?.sensitivity))
        ? Math.max(0.35, Math.min(2.2, Number(parsed.sensitivity)))
        : DEFAULT_SETTINGS.sensitivity,
      creativeMode: Boolean(parsed?.creativeMode),
      timePaused: Boolean(parsed?.timePaused),
      worldSize: validWorldSize(parsed?.worldSize),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
