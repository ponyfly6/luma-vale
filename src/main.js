import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
import { BLOCK_DEFS, BLOCK_TYPES, HOTBAR_TYPES } from './core/blocks.js';
import { VoxelWorldData, DIRECTIONS, blockKey } from './core/world.js';
import { Inventory, RECIPES, RECIPE_BY_ID } from './core/inventory.js';
import { canPlaceBlock } from './core/collision.js';
import {
  clearWorldState,
  loadSettings,
  loadWorldState,
  saveSettings,
  saveWorldState,
} from './core/storage.js';
import { FirstPersonPlayer } from './player.js';
import { GameUI } from './ui.js';
import { SoundEngine } from './audio.js';
import { VoxelRenderer } from './render/voxel-renderer.js';
import { Atmosphere } from './render/atmosphere.js';
import { VoxelCreature, SkyFlock } from './render/creature.js';
import { HandView } from './render/hand-view.js';
import { MiniMapRenderer } from './render/minimap.js';

const THREE_CDN_VERSION = '0.170.0';
const DEFAULT_SEED = 'AURORA-1847';
const INTERACTION_DISTANCE = 6;
const REPEAT_ACTION_INTERVAL = 0.21;
const WHEEL_THRESHOLD = 36;
const SAPLING_GROW_SECONDS = 18;
const VALID_WORLD_SIZES = [64, 96, 128];
const SEED_WORDS = ['AURORA', 'LUMA', 'MOSS', 'FERN', 'EMBER', 'VALE', 'GLADE', 'MIST', 'DRIFT', 'GROVE'];

function cleanSeed(value) {
  const clean = String(value || DEFAULT_SEED)
    .trim()
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return clean || DEFAULT_SEED;
}

function generateRandomSeed() {
  const word = SEED_WORDS[Math.floor(Math.random() * SEED_WORDS.length)];
  const num = Math.floor(1000 + Math.random() * 9000);
  return `${word}-${num}`;
}

function seedFromLocation() {
  return cleanSeed(new URLSearchParams(window.location.search).get('seed'));
}

function sizeFromLocation(fallback) {
  const raw = Number(new URLSearchParams(window.location.search).get('size'));
  return VALID_WORLD_SIZES.includes(raw) ? raw : fallback;
}

function updateLocationParams(seed, worldSize) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('seed', cleanSeed(seed));
    if (VALID_WORLD_SIZES.includes(worldSize) && worldSize !== 96) {
      url.searchParams.set('size', String(worldSize));
    } else {
      url.searchParams.delete('size');
    }
    window.history.replaceState(null, '', url.toString());
  } catch {
    // Ignore history API restrictions in opaque origins
  }
}

function isEditableTarget(target) {
  return Boolean(
    target?.isContentEditable
    || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName),
  );
}

function defaultInventoryCounts() {
  return {
    grass: 8,
    dirt: 12,
    stone: 8,
    sand: 8,
    planks: 8,
    log: 0,
    leaves: 0,
    stone_brick: 4,
    lantern: 4,
    glass: 4,
    sapling: 2,
  };
}

class LumaValeGame {
  constructor() {
    this.seed = seedFromLocation();
    this.container = document.querySelector('#game');
    this.hotbarTypes = [...HOTBAR_TYPES];
    this.selectedIndex = 0;
    this.currentTarget = null;
    this.lastTargetKey = '';
    this.started = false;
    this.running = false;
    this.hudHidden = false;
    this.minimapVisible = true;
    this.settings = loadSettings();
    this.settings.worldSize = sizeFromLocation(this.settings.worldSize ?? 96);
    this.sound = new SoundEngine({ muted: this.settings.muted });

    this.creatures = [];
    this.creature = null;
    this.skyFlock = null;
    this.lanternMarkers = [];
    this.saplings = new Map();
    this.mouseAction = null;
    this.actionRepeatTimer = 0;
    this.wheelAccum = 0;
    this.lastSpaceDownAt = 0;
    this.saveTimer = 0;
    this.autosaveClock = 0;
    this.wasUnderwater = false;

    this.minimap = new MiniMapRenderer(document.querySelector('#minimap-canvas'));

    this.ui = new GameUI({
      seed: this.seed,
      onStart: (seed) => this.startFromGesture(seed),
      onCraft: () => this.craftPlanks(),
      onSelect: (index) => this.selectSlot(index),
      onCraftRecipe: (recipeId) => this.craftRecipe(recipeId),
      onEquipMaterial: (type) => this.equipMaterial(type),
      onRandomSeed: () => generateRandomSeed(),
      onToggleSound: () => this.toggleSound(),
      onToggleCreative: () => this.toggleCreativeMode(),
      onCycleTime: () => this.cycleTimePeriod(),
      onResetWorld: () => this.resetCurrentWorld(),
      onSensitivityChange: (value) => this.setSensitivity(value),
      onWorldSizeChange: (size) => this.setWorldSize(size),
    });
  }

  init() {
    this.ui.setLoading(0.08, 'Preparing the sky');
    this.createThreeScene();
    this.atmosphere = new Atmosphere(this.scene, this.renderer);
    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = INTERACTION_DISTANCE;
    this.clock = new THREE.Clock();

    this.loadWorld(this.seed, { showProgress: true });
    this.bindEvents();
    this.ui.syncSettings(this.settings);
    this.ui.setLoading(1, 'The vale is ready');

    requestAnimationFrame(() => {
      this.ui.finishLoading();
      this.running = true;
      document.body.dataset.ready = 'true';
      this.clock.start();
      this.animate();
    });

    globalThis.__LUMA_VALE__ = this;
  }

  loadWorld(seed, { showProgress = false, ignoreSave = false, sizeOverride = null } = {}) {
    this.seed = cleanSeed(seed);
    const saved = ignoreSave ? null : loadWorldState(this.seed);
    const requestedSize = sizeOverride
      ?? (saved?.worldSize && VALID_WORLD_SIZES.includes(saved.worldSize) ? saved.worldSize : null)
      ?? this.settings.worldSize
      ?? 96;
    const worldSize = VALID_WORLD_SIZES.includes(requestedSize) ? requestedSize : 96;
    this.settings.worldSize = worldSize;
    updateLocationParams(this.seed, worldSize);

    this._disposeWorldEntities();

    if (showProgress) this.ui.setLoading(0.24, `Charting ${worldSize}×${worldSize} · ${this.seed}`);
    this.world = new VoxelWorldData(this.seed, {
      size: worldSize,
      maxHeight: 36,
      waterLevel: 8,
    });

    const compatibleSave = saved && (!saved.worldSize || saved.worldSize === worldSize) ? saved : null;
    if (compatibleSave?.diff) {
      this.world.applyDiff(compatibleSave.diff);
    }

    if (showProgress) this.ui.setLoading(0.52, 'Carving the archipelago');
    this.voxels = new VoxelRenderer(this.scene, this.world, BLOCK_DEFS);
    this.ui.setSwatchUrls(this.voxels.swatchUrls);
    this._refreshLanternMarkers();

    if (showProgress) this.ui.setLoading(0.74, 'Finding a safe clearing');
    const spawn = this.world.findSpawn();
    const startPos = compatibleSave?.player ?? spawn;
    this.player = new FirstPersonPlayer(this.camera, this.world, spawn, {
      onStep: (blockType) => this.sound.playStep(BLOCK_DEFS[blockType]?.soundGroup ?? 'grass'),
      onJump: () => this.sound.playJump(),
      onLand: (blockType) => this.sound.playLand(BLOCK_DEFS[blockType]?.soundGroup ?? 'grass'),
      onWaterChange: () => this.sound.playSplash(),
    });
    this.player.setSensitivity(this.settings.sensitivity);
    this.player.setCreativeMode(this.settings.creativeMode);
    if (compatibleSave?.player) {
      this.player.teleport(startPos);
      this.player.yaw = compatibleSave.player.yaw;
      this.player.pitch = compatibleSave.player.pitch;
      this.player.syncCamera();
    }

    this.inventory = new Inventory(
      compatibleSave?.inventory && Object.keys(compatibleSave.inventory).length > 0
        ? compatibleSave.inventory
        : defaultInventoryCounts(),
    );
    this.hotbarTypes = compatibleSave?.hotbar?.length >= 7 ? [...compatibleSave.hotbar] : [...HOTBAR_TYPES];
    this.selectedIndex = Math.min(this.selectedIndex, this.hotbarTypes.length - 1);

    this.atmosphere.resizeShadowBounds?.(this.world.size, this.world);
    this.atmosphere.setWaterLevel?.(this.world.waterLevel);
    this.atmosphere.updateShadowFocus?.(this.player.position.x, this.player.position.z);
    if (compatibleSave?.phase != null) {
      this.atmosphere.setPhase(compatibleSave.phase);
      this.atmosphere.update(0);
    }

    // Track any existing saplings placed in saved world
    this.saplings.clear();
    for (const [key, type] of this.world.blocks) {
      if (type === BLOCK_TYPES.SAPLING) {
        const [x, y, z] = key.split(',').map(Number);
        this.saplings.set(key, { x, y, z, timer: SAPLING_GROW_SECONDS });
      }
    }

    // Spawn a lively Mossling family scaled to island size + sky birds
    const mosslingCount = worldSize >= 128 ? 10 : worldSize >= 96 ? 8 : 5;
    const creatureSpawns = this.findCreatureSpawns(spawn, mosslingCount);
    this.creatures = creatureSpawns.map(
      (pos, idx) => new VoxelCreature(this.scene, this.world, pos, `${this.seed}:mossling:${idx}`),
    );
    this.creature = this.creatures[0];
    this.skyFlock = new SkyFlock(this.scene, this.world.size, `${this.seed}:birds`);

    this.handView = new HandView(this.camera, this.voxels);
    this.minimap.rebuildTerrain(this.world);
    this.refreshInventoryUI();
    this.selectSlot(this.selectedIndex);
    this.ui.setSeed(this.seed);
    this.ui.setWorldSize(worldSize);
    this.ui.setCompass(this.player.getCompassInfo(), this.player.flying);

    if (compatibleSave && !showProgress) {
      this.ui.showToast(`Restored saved vale · ${this.seed}`, 'success');
    }
  }

  _refreshLanternMarkers() {
    const markers = [];
    if (this.voxels?.chunks instanceof Map) {
      for (const chunk of this.voxels.chunks.values()) {
        for (const light of chunk.lights ?? []) {
          if (light.type === BLOCK_TYPES.LANTERN) markers.push(light);
        }
      }
    }
    this.lanternMarkers = markers;
  }

  _disposeWorldEntities() {
    this.clearTarget();
    this.voxels?.dispose();
    this.voxels = null;
    this.handView?.dispose();
    this.handView = null;
    this.skyFlock?.dispose();
    this.skyFlock = null;
    for (const creature of this.creatures) {
      creature.dispose();
    }
    this.creatures = [];
    this.creature = null;
  }

  createThreeScene() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 420);
    this.scene.add(this.camera);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.id = 'world-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'Luma Vale 3D world');
    this.container.append(this.renderer.domElement);
  }

  bindEvents() {
    const canvas = this.renderer.domElement;

    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('beforeunload', () => this.persistWorld());
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === canvas;
      this.player.setEnabled(locked && !this.ui.inventoryOpen);
      this.ui.setPointerLocked(locked);
      if (!locked) {
        this.mouseAction = null;
        this.clearTarget();
        this.persistWorld();
      }
    });
    document.addEventListener('pointerlockerror', () => {
      this.ui.showToast('Pointer lock was unavailable. Click Enter again.', 'warning');
    });
    document.addEventListener('mousemove', (event) => {
      if (document.pointerLockElement === canvas) {
        this.player.handleMouseMove(event.movementX, event.movementY);
      }
    });
    document.addEventListener('keydown', (event) => this.onKey(event, true));
    document.addEventListener('keyup', (event) => this.onKey(event, false));
    window.addEventListener('blur', () => {
      this.mouseAction = null;
      this.player.setEnabled(false);
    });

    canvas.addEventListener('mousedown', (event) => {
      if (document.pointerLockElement !== canvas || this.ui.inventoryOpen) return;
      this.sound.unlock();
      if (event.button === 0) {
        this.mineTarget();
        this.mouseAction = 'mine';
        this.actionRepeatTimer = REPEAT_ACTION_INTERVAL;
      }
      if (event.button === 1 && this.currentTarget) {
        event.preventDefault();
        this.pickBlockType(this.currentTarget.block.type);
      }
      if (event.button === 2) {
        if (!this.tryInteractCreature()) {
          this.placeTarget();
          this.mouseAction = 'place';
          this.actionRepeatTimer = REPEAT_ACTION_INTERVAL;
        }
      }
    });
    window.addEventListener('mouseup', () => {
      this.mouseAction = null;
    });
    canvas.addEventListener('wheel', (event) => {
      if (document.pointerLockElement !== canvas) return;
      this.wheelAccum += event.deltaY;
      if (Math.abs(this.wheelAccum) < WHEEL_THRESHOLD) return;
      const direction = Math.sign(this.wheelAccum);
      this.wheelAccum = 0;
      const len = this.hotbarTypes.length;
      this.selectSlot((this.selectedIndex + direction + len) % len);
    }, { passive: true });
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    document.addEventListener('contextmenu', (event) => event.preventDefault());

    document.querySelector('#close-inventory')?.addEventListener('click', () => {
      if (!this.ui.inventoryOpen) this.requestPointerLock();
    });
  }

  requestPointerLock() {
    try {
      const request = this.renderer.domElement.requestPointerLock();
      request?.catch?.(() => {
        this.ui.showToast('Pointer lock is unavailable in this browser context.', 'warning');
      });
    } catch {
      this.ui.showToast('Pointer lock is unavailable in this browser context.', 'warning');
    }
  }

  startFromGesture(requestedSeed) {
    this.sound.unlock();
    const nextSeed = cleanSeed(requestedSeed);
    if (nextSeed !== this.seed) {
      this.persistWorld();
      this.loadWorld(nextSeed);
    }
    this.started = true;
    this.requestPointerLock();
  }

  setWorldSize(size) {
    if (!VALID_WORLD_SIZES.includes(size) || size === this.world?.size) return;
    this.settings.worldSize = size;
    saveSettings(this.settings);
    this.loadWorld(this.seed, { sizeOverride: size, ignoreSave: true });
    this.ui.showToast(`Archipelago resized to ${size}×${size}`, 'success');
  }

  onKey(event, pressed) {
    if (isEditableTarget(event.target) || !this.started) return;

    const handledMovement = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'Space'];
    if (handledMovement.includes(event.code)) this.player.setKey(event.code, pressed);
    if (!pressed || event.repeat) return;

    if (event.code === 'Space') {
      event.preventDefault();
      const now = performance.now();
      if (now - this.lastSpaceDownAt < 280) {
        const flying = this.player.toggleFlight();
        this.ui.showToast(flying ? 'Flight on · Space up, Shift down' : 'Flight off');
        this.lastSpaceDownAt = 0;
        return;
      }
      this.lastSpaceDownAt = now;
      this.player.tryJump();
    }

    if (event.code === 'KeyF') {
      event.preventDefault();
      const flying = this.player.toggleFlight();
      this.ui.showToast(flying ? 'Flight on · Space up, Shift down' : 'Flight off');
    }

    if (event.code === 'KeyM') {
      event.preventDefault();
      this.minimapVisible = !this.minimapVisible;
      this.minimap.setVisible(this.minimapVisible);
    }

    if (event.code === 'KeyH') {
      event.preventDefault();
      this.hudHidden = !this.hudHidden;
      this.ui.setHudHidden(this.hudHidden);
    }

    if (/^Digit[1-9]$/.test(event.code)) {
      const index = Number(event.code.slice(5)) - 1;
      if (index < this.hotbarTypes.length) {
        event.preventDefault();
        this.selectSlot(index);
      }
    }

    if (event.code === 'KeyE') {
      event.preventDefault();
      const willOpen = !this.ui.inventoryOpen;
      this.ui.toggleInventory(willOpen);
      if (willOpen) {
        document.exitPointerLock?.();
        this.player.setEnabled(false);
        this.refreshInventoryUI();
      } else {
        this.requestPointerLock();
      }
    }

    if (event.code === 'KeyC') {
      event.preventDefault();
      this.craftPlanks();
    }
  }

  toggleSound() {
    this.settings.muted = !this.settings.muted;
    this.sound.setMuted(this.settings.muted);
    this.ui.syncSettings(this.settings);
    saveSettings(this.settings);
    this.ui.showToast(this.settings.muted ? 'Sound muted' : 'Sound enabled');
  }

  toggleCreativeMode() {
    this.settings.creativeMode = !this.settings.creativeMode;
    this.player.setCreativeMode(this.settings.creativeMode);
    this.ui.syncSettings(this.settings);
    this.refreshInventoryUI();
    this.syncHandView();
    saveSettings(this.settings);
    this.ui.showToast(
      this.settings.creativeMode
        ? 'Creative mode · Unlimited blocks (press F anytime to fly)'
        : 'Explore mode · Gather & craft materials',
      'success',
    );
  }

  cycleTimePeriod() {
    const sky = this.atmosphere.advancePeriod();
    this.ui.setTime(sky.label);
    this.ui.showToast(`Vale time · ${sky.label}`);
    this.scheduleSave();
  }

  setSensitivity(value) {
    this.settings.sensitivity = value;
    this.player?.setSensitivity(value);
    saveSettings(this.settings);
  }

  resetCurrentWorld() {
    clearWorldState(this.seed);
    this.loadWorld(this.seed, { ignoreSave: true, sizeOverride: this.settings.worldSize });
    this.ui.showToast(`Reset ${this.seed} to its wild state`, 'warning');
  }

  scheduleSave() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.persistWorld(), 750);
  }

  persistWorld() {
    if (!this.world || !this.inventory || !this.player) return;
    saveWorldState(this.seed, {
      worldSize: this.world.size,
      diff: this.world.exportDiff(),
      inventory: this.inventory.toJSON(),
      hotbar: this.hotbarTypes,
      player: {
        x: this.player.position.x,
        y: this.player.position.y,
        z: this.player.position.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
      },
      phase: this.atmosphere?.phase ?? 0.36,
    });
  }

  pickBlockType(type) {
    const existing = this.hotbarTypes.indexOf(type);
    if (existing >= 0) {
      this.selectSlot(existing);
      return;
    }
    if (!BLOCK_DEFS[type] || type === BLOCK_TYPES.WATER) return;
    this.hotbarTypes[this.selectedIndex] = type;
    this.refreshInventoryUI();
    this.selectSlot(this.selectedIndex);
    this.scheduleSave();
  }

  equipMaterial(type) {
    if (!BLOCK_DEFS[type] || type === BLOCK_TYPES.WATER) return;
    const existing = this.hotbarTypes.indexOf(type);
    if (existing >= 0) {
      this.selectSlot(existing);
    } else {
      this.hotbarTypes[this.selectedIndex] = type;
      this.refreshInventoryUI();
      this.selectSlot(this.selectedIndex);
    }
    this.ui.showToast(`Equipped ${BLOCK_DEFS[type]?.label ?? type}`, 'success');
    this.scheduleSave();
  }

  selectSlot(index) {
    this.selectedIndex = Math.max(0, Math.min(index, this.hotbarTypes.length - 1));
    this.ui.selectHotbarIndex(this.selectedIndex);
    this.syncHandView();
  }

  syncHandView() {
    if (!this.handView || !this.inventory) return;
    const type = this.hotbarTypes[this.selectedIndex];
    const hasCount = this.settings.creativeMode || this.inventory.has(type, 1);
    this.handView.setBlock(type, hasCount);
  }

  refreshInventoryUI() {
    this.ui.renderHotbar(this.hotbarTypes, this.inventory, this.selectedIndex, BLOCK_DEFS);
    this.ui.renderInventory(this.inventory, BLOCK_DEFS, RECIPES);
    this.syncHandView();
  }

  craftPlanks() {
    return this.craftRecipe('planks');
  }

  craftRecipe(recipeId) {
    if (!this.inventory) return false;
    const recipe = RECIPE_BY_ID[recipeId];
    if (!recipe) return false;

    if (this.inventory.craft(recipeId)) {
      this.sound.playCraft();
      this.refreshInventoryUI();
      const outLabel = BLOCK_DEFS[recipe.output.type]?.label ?? recipe.output.type;
      this.ui.showToast(`Crafted ${recipe.output.count} ${outLabel}`, 'success');
      this.scheduleSave();
      return true;
    }

    const firstMissing = recipe.inputs.find((input) => !this.inventory.has(input.type, input.count));
    const missingLabel = BLOCK_DEFS[firstMissing?.type]?.label?.toLowerCase() ?? 'materials';
    this.sound.playBlocked();
    this.ui.showToast(`Need more ${missingLabel} to craft ${recipe.title.toLowerCase()}`, 'warning');
    this.ui.flashBlocked();
    return false;
  }

  _affectedTypesAt(x, y, z, primaryType) {
    const types = new Set();
    if (primaryType) types.add(primaryType);
    for (const dir of DIRECTIONS) {
      const neighbor = this.world.get(x + dir.x, y + dir.y, z + dir.z);
      if (neighbor) types.add(neighbor);
    }
    return types;
  }

  tryInteractCreature() {
    const heldType = this.hotbarTypes[this.selectedIndex];
    const lookDir = new THREE.Vector3();
    this.camera.getWorldDirection(lookDir);
    const camPos = this.camera.position;

    for (const mossling of this.creatures) {
      const targetPos = mossling.root.position.clone().add(new THREE.Vector3(0, 0.9, 0));
      const toCreature = targetPos.clone().sub(camPos);
      const dist = toCreature.length();
      if (dist > 4.2 || dist < 0.3) continue;
      if (toCreature.normalize().dot(lookDir) < 0.86) continue;

      mossling.reactHappy();
      this.sound.playFeed();
      this.voxels.spawnBurst(targetPos.x, targetPos.y + 0.5, targetPos.z, '#d9ff77', 14, 3.2);
      const isTreat = heldType === BLOCK_TYPES.LEAVES
        || heldType === BLOCK_TYPES.PINE_LEAVES
        || heldType === BLOCK_TYPES.SAPLING
        || heldType === BLOCK_TYPES.FLOWER;
      if (isTreat && (this.settings.creativeMode || this.inventory.remove(heldType, 1))) {
        this.inventory.add(BLOCK_TYPES.LANTERN, 1);
        this.refreshInventoryUI();
        this.ui.showToast('The mossling happily shared a Lantern!', 'success');
        this.scheduleSave();
      } else {
        this.ui.showToast('The mossling chirps happily! (Offer Leaves or Flowers for a Lantern)', 'success');
      }
      return true;
    }
    return false;
  }

  mineTarget() {
    if (!this.currentTarget) return;
    const { x, y, z, type } = this.currentTarget.block;
    if (y <= 0) {
      this.sound.playBlocked();
      this.ui.showToast('The deep foundation cannot be moved', 'warning');
      this.ui.flashBlocked();
      return;
    }

    const dirtyTypes = this._affectedTypesAt(x, y, z, type);
    this.world.remove(x, y, z);
    this.saplings.delete(blockKey(x, y, z));
    this.inventory.add(type, 1);

    let extraMessage = '';
    if ((type === BLOCK_TYPES.LEAVES || type === BLOCK_TYPES.PINE_LEAVES) && Math.random() < 0.22) {
      this.inventory.add(BLOCK_TYPES.SAPLING, 1);
      extraMessage = ' (+1 Sapling)';
    }

    this.handView?.triggerSwing();
    this.sound.playMine(BLOCK_DEFS[type]?.soundGroup ?? 'stone');
    this.voxels.spawnBurst(x, y, z, BLOCK_DEFS[type]?.color ?? '#8aa06b', 12);
    this.afterWorldEdit(`${BLOCK_DEFS[type]?.label ?? type} collected${extraMessage}`, dirtyTypes, { x, y, z });
  }

  placeTarget() {
    if (!this.currentTarget) return;
    const type = this.hotbarTypes[this.selectedIndex];
    if (!this.settings.creativeMode && !this.inventory.has(type, 1)) {
      this.sound.playBlocked();
      this.ui.showToast(`No ${BLOCK_DEFS[type]?.label ?? type} blocks left`, 'warning');
      this.ui.flashBlocked();
      return;
    }

    const { block, normal } = this.currentTarget;
    const x = block.x + Math.round(normal.x);
    const y = block.y + Math.round(normal.y);
    const z = block.z + Math.round(normal.z);
    if (!canPlaceBlock(this.world, x, y, z, this.player.position, this.player.size)) {
      this.sound.playBlocked();
      this.ui.showToast('That space is blocked', 'warning');
      this.ui.flashBlocked();
      return;
    }

    const dirtyTypes = this._affectedTypesAt(x, y, z, type);
    this.world.set(x, y, z, type);
    if (!this.settings.creativeMode) {
      this.inventory.remove(type, 1);
    }

    if (type === BLOCK_TYPES.SAPLING) {
      this.saplings.set(blockKey(x, y, z), { x, y, z, timer: SAPLING_GROW_SECONDS });
    }

    this.handView?.triggerSwing();
    this.sound.playPlace(BLOCK_DEFS[type]?.soundGroup ?? 'stone');
    this.voxels.spawnBurst(x, y, z, BLOCK_DEFS[type]?.color ?? '#d9ff77', 6, 1.5);
    this.afterWorldEdit(`${BLOCK_DEFS[type]?.label ?? type} placed`, dirtyTypes, { x, y, z });
  }

  afterWorldEdit(message, dirtyTypes = null, editedCoord = null) {
    this.voxels.rebuild(dirtyTypes, editedCoord);
    this._refreshLanternMarkers();
    if (editedCoord) {
      this.minimap.updateCell(this.world, editedCoord.x, editedCoord.z);
    }
    this.clearTarget();
    this.refreshInventoryUI();
    this.ui.showToast(message);
    this.scheduleSave();
  }

  updateSaplings(delta) {
    if (this.saplings.size === 0) return;
    const grownCoords = [];

    for (const [key, entry] of this.saplings) {
      if (this.world.get(entry.x, entry.y, entry.z) !== BLOCK_TYPES.SAPLING) {
        this.saplings.delete(key);
        continue;
      }
      entry.timer -= delta;
      if (entry.timer <= 0) {
        const grew = this.world.growTreeAt(entry.x, entry.y, entry.z);
        this.saplings.delete(key);
        if (grew) {
          for (let dx = -2; dx <= 2; dx += 1) {
            for (let dz = -2; dz <= 2; dz += 1) {
              grownCoords.push({ x: entry.x + dx, y: entry.y, z: entry.z + dz });
              this.minimap.updateCell(this.world, entry.x + dx, entry.z + dz);
            }
          }
          this.voxels.spawnBurst(entry.x, entry.y + 2, entry.z, '#68a84f', 18, 3.2);
          this.sound.playCraft();
        }
      }
    }

    if (grownCoords.length > 0) {
      this.voxels.rebuild(null, grownCoords);
      this.ui.showToast('A sapling sprouted into a new tree!', 'success');
      this.scheduleSave();
    }
  }

  updateTarget() {
    if (document.pointerLockElement !== this.renderer.domElement || this.ui.inventoryOpen) {
      this.clearTarget();
      return;
    }
    this.raycaster.setFromCamera({ x: 0, y: 0 }, this.camera);
    const hit = this.voxels.raycast(this.raycaster);
    if (!hit || hit.distance > INTERACTION_DISTANCE) {
      this.clearTarget();
      return;
    }

    this.currentTarget = hit;
    const placeX = hit.block.x + Math.round(hit.normal.x);
    const placeY = hit.block.y + Math.round(hit.normal.y);
    const placeZ = hit.block.z + Math.round(hit.normal.z);
    const selectedType = this.hotbarTypes[this.selectedIndex];
    const hasBlock = this.settings.creativeMode || this.inventory.has(selectedType, 1);
    const preview = hasBlock && canPlaceBlock(
      this.world,
      placeX,
      placeY,
      placeZ,
      this.player.position,
      this.player.size,
    )
      ? { x: placeX, y: placeY, z: placeZ }
      : null;

    this.voxels.setTarget(hit, preview);
    const key = `${hit.block.x},${hit.block.y},${hit.block.z}`;
    if (key !== this.lastTargetKey) {
      this.lastTargetKey = key;
      this.ui.setTarget(BLOCK_DEFS[hit.block.type]?.label ?? hit.block.type);
    }
  }

  clearTarget() {
    if (!this.currentTarget && !this.lastTargetKey) return;
    this.currentTarget = null;
    this.lastTargetKey = '';
    this.voxels?.clearTarget();
    this.ui.setTarget('');
  }

  findCreatureSpawns(playerSpawn, count = 6) {
    const spawns = [];
    const maxRadius = Math.max(18, Math.floor(this.world.halfSize * 0.85));
    const minSpacing = this.world.size >= 96 ? 11 : 6.5;

    for (let radius = 7; radius < maxRadius && spawns.length < count; radius += 4) {
      for (let angle = 0; angle < Math.PI * 2 && spawns.length < count; angle += Math.PI / 6) {
        const x = Math.round(playerSpawn.x + Math.cos(angle) * radius);
        const z = Math.round(playerSpawn.z + Math.sin(angle) * radius);
        if (!this.world.inBounds(x, z)) continue;
        const farEnough = spawns.every((other) => Math.hypot(other.x - x, other.z - z) >= minSpacing);
        if (!farEnough) continue;
        const surface = this.world.getSurfaceY(x, z, { includeWater: false });
        const type = this.world.get(x, surface, z);
        if (surface > this.world.waterLevel && (type === 'grass' || type === 'sand' || type === 'snow')) {
          spawns.push({ x, y: surface + 0.55, z });
        }
      }
    }
    if (spawns.length === 0) {
      spawns.push({ x: playerSpawn.x + 3, y: playerSpawn.y, z: playerSpawn.z + 3 });
    }
    return spawns;
  }

  onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  }

  animate = () => {
    if (!this.running) return;
    requestAnimationFrame(this.animate);
    const delta = Math.min(this.clock.getDelta(), 0.1);
    this.player.update(delta);

    if (this.player.underwater !== this.wasUnderwater) {
      this.wasUnderwater = this.player.underwater;
      this.atmosphere.setUnderwater(this.wasUnderwater);
      this.ui.setUnderwater(this.wasUnderwater);
    }

    this.ui.setCompass(this.player.getCompassInfo(), this.player.flying);
    this.updateTarget();

    // Hold-to-mine / hold-to-place continuous building
    if (this.mouseAction && document.pointerLockElement === this.renderer.domElement && !this.ui.inventoryOpen) {
      this.actionRepeatTimer -= delta;
      if (this.actionRepeatTimer <= 0) {
        this.actionRepeatTimer = REPEAT_ACTION_INTERVAL;
        if (this.mouseAction === 'mine') this.mineTarget();
        else if (this.mouseAction === 'place') this.placeTarget();
      }
    }

    this.updateSaplings(delta);
    const sky = this.atmosphere.update(delta);
    this.ui.setTime(sky.label);
    this.voxels.update(delta, this.player.position);

    const heldType = this.hotbarTypes[this.selectedIndex];
    const creatureOptions = { heldType, nightFactor: this.atmosphere.nightFactor };
    for (const mossling of this.creatures) {
      mossling.update(delta, this.player.position, creatureOptions);
    }
    this.skyFlock?.update(delta);

    this.handView?.update(delta, this.player.stepAmount);
    this.minimap.render(delta, {
      player: this.player,
      creatures: this.creatures,
      lanterns: this.lanternMarkers,
    });

    this.autosaveClock += delta;
    if (this.autosaveClock >= 15) {
      this.autosaveClock = 0;
      this.persistWorld();
    }

    this.renderer.render(this.scene, this.camera);
  };
}

try {
  const game = new LumaValeGame();
  game.init();
  console.info(`Luma Vale ${THREE_CDN_VERSION} · seed ${game.seed}`);
} catch (error) {
  console.error('Luma Vale failed to start', error);
  const loadingStatus = document.querySelector('#loading-status');
  if (loadingStatus) loadingStatus.textContent = 'The vale could not start. Check the console and refresh.';
  document.body.dataset.error = error?.message || 'startup error';
}
