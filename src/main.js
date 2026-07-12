import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
import { BLOCK_DEFS, HOTBAR_TYPES } from './core/blocks.js';
import { VoxelWorldData } from './core/world.js';
import { Inventory } from './core/inventory.js';
import { canPlaceBlock } from './core/collision.js';
import { FirstPersonPlayer } from './player.js';
import { GameUI } from './ui.js';
import { VoxelRenderer } from './render/voxel-renderer.js';
import { Atmosphere } from './render/atmosphere.js';
import { VoxelCreature } from './render/creature.js';

const THREE_CDN_VERSION = '0.170.0';
const DEFAULT_SEED = 'AURORA-1847';
const INTERACTION_DISTANCE = 6;

function cleanSeed(value) {
  const clean = String(value || DEFAULT_SEED)
    .trim()
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return clean || DEFAULT_SEED;
}

function seedFromLocation() {
  return cleanSeed(new URLSearchParams(window.location.search).get('seed'));
}

function reloadWithSeed(seed) {
  const url = new URL(window.location.href);
  url.searchParams.set('seed', cleanSeed(seed));
  window.location.href = url.toString();
}

function isEditableTarget(target) {
  return Boolean(
    target?.isContentEditable
    || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName),
  );
}

class LumaValeGame {
  constructor() {
    this.seed = seedFromLocation();
    this.container = document.querySelector('#game');
    this.selectedIndex = 0;
    this.currentTarget = null;
    this.lastTargetKey = '';
    this.started = false;
    this.running = false;

    this.ui = new GameUI({
      seed: this.seed,
      onStart: (seed) => this.startFromGesture(seed),
      onCraft: () => this.craftPlanks(),
      onSelect: (index) => this.selectSlot(index),
    });
  }

  init() {
    this.ui.setLoading(0.08, 'Preparing the sky');
    this.createThreeScene();

    this.ui.setLoading(0.22, `Growing ${this.seed}`);
    this.world = new VoxelWorldData(this.seed, {
      size: 40,
      maxHeight: 24,
      waterLevel: 7,
    });

    this.ui.setLoading(0.52, 'Carving the island');
    this.voxels = new VoxelRenderer(this.scene, this.world, BLOCK_DEFS);

    this.ui.setLoading(0.72, 'Finding a safe clearing');
    const spawn = this.world.findSpawn();
    this.player = new FirstPersonPlayer(this.camera, this.world, spawn);
    this.inventory = new Inventory({
      grass: 8,
      dirt: 12,
      stone: 8,
      sand: 8,
      planks: 8,
      log: 0,
    });

    this.atmosphere = new Atmosphere(this.scene, this.renderer);
    this.atmosphere.resizeShadowBounds?.(this.world.size);
    const creatureSpawn = this.findCreatureSpawn(spawn);
    this.creature = new VoxelCreature(this.scene, this.world, creatureSpawn, `${this.seed}:mossling`);

    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = INTERACTION_DISTANCE;
    this.clock = new THREE.Clock();
    this.bindEvents();
    this.refreshInventoryUI();
    this.selectSlot(0);
    this.ui.setSeed(this.seed);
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

  createThreeScene() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 180);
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
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === canvas;
      this.player.setEnabled(locked && !this.ui.inventoryOpen);
      this.ui.setPointerLocked(locked);
      if (!locked) this.clearTarget();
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
    window.addEventListener('blur', () => this.player.setEnabled(false));

    canvas.addEventListener('mousedown', (event) => {
      if (document.pointerLockElement !== canvas || this.ui.inventoryOpen) return;
      if (event.button === 0) this.mineTarget();
      if (event.button === 2) this.placeTarget();
    });
    canvas.addEventListener('wheel', (event) => {
      if (document.pointerLockElement !== canvas) return;
      const direction = Math.sign(event.deltaY);
      this.selectSlot((this.selectedIndex + direction + HOTBAR_TYPES.length) % HOTBAR_TYPES.length);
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
    const nextSeed = cleanSeed(requestedSeed);
    if (nextSeed !== this.seed) {
      reloadWithSeed(nextSeed);
      return;
    }
    this.started = true;
    this.requestPointerLock();
  }

  onKey(event, pressed) {
    if (isEditableTarget(event.target) || !this.started) return;

    const handledMovement = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight'];
    if (handledMovement.includes(event.code)) this.player.setKey(event.code, pressed);
    if (!pressed || event.repeat) return;

    if (event.code === 'Space') {
      event.preventDefault();
      this.player.tryJump();
    }

    if (/^Digit[1-9]$/.test(event.code)) {
      const index = Number(event.code.slice(5)) - 1;
      if (index < HOTBAR_TYPES.length) {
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

  selectSlot(index) {
    this.selectedIndex = Math.max(0, Math.min(index, HOTBAR_TYPES.length - 1));
    const type = HOTBAR_TYPES[this.selectedIndex];
    this.ui.renderHotbar(HOTBAR_TYPES, this.inventory, this.selectedIndex, BLOCK_DEFS);
    this.ui.setSelected(type, BLOCK_DEFS[type]?.label ?? type);
  }

  refreshInventoryUI() {
    this.ui.renderHotbar(HOTBAR_TYPES, this.inventory, this.selectedIndex, BLOCK_DEFS);
    this.ui.renderInventory(this.inventory, BLOCK_DEFS);
  }

  craftPlanks() {
    if (!this.inventory) return;
    if (this.inventory.craftPlanks()) {
      this.refreshInventoryUI();
      this.ui.showToast('Crafted 4 planks from 1 log', 'success');
    } else {
      this.ui.showToast('Collect a log before crafting planks', 'warning');
      this.ui.flashBlocked();
    }
  }

  mineTarget() {
    if (!this.currentTarget) return;
    const { x, y, z, type } = this.currentTarget.block;
    if (y <= 0) {
      this.ui.showToast('The deep foundation cannot be moved', 'warning');
      this.ui.flashBlocked();
      return;
    }
    this.world.remove(x, y, z);
    this.inventory.add(type, 1);
    this.afterWorldEdit(`${BLOCK_DEFS[type]?.label ?? type} collected`);
  }

  placeTarget() {
    if (!this.currentTarget) return;
    const type = HOTBAR_TYPES[this.selectedIndex];
    if (!this.inventory.has(type, 1)) {
      this.ui.showToast(`No ${BLOCK_DEFS[type]?.label ?? type} blocks left`, 'warning');
      this.ui.flashBlocked();
      return;
    }

    const { block, normal } = this.currentTarget;
    const x = block.x + Math.round(normal.x);
    const y = block.y + Math.round(normal.y);
    const z = block.z + Math.round(normal.z);
    if (!canPlaceBlock(this.world, x, y, z, this.player.position, this.player.size)) {
      this.ui.showToast('That space is blocked', 'warning');
      this.ui.flashBlocked();
      return;
    }

    this.world.set(x, y, z, type);
    this.inventory.remove(type, 1);
    this.afterWorldEdit(`${BLOCK_DEFS[type]?.label ?? type} placed`);
  }

  afterWorldEdit(message) {
    this.voxels.rebuild();
    this.clearTarget();
    this.refreshInventoryUI();
    this.ui.showToast(message);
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
    this.voxels.setTarget(hit);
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

  findCreatureSpawn(playerSpawn) {
    for (let radius = 7; radius < 16; radius += 2) {
      for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
        const x = Math.round(playerSpawn.x + Math.cos(angle) * radius);
        const z = Math.round(playerSpawn.z + Math.sin(angle) * radius);
        if (!this.world.inBounds(x, z)) continue;
        const surface = this.world.getSurfaceY(x, z, { includeWater: false });
        const type = this.world.get(x, surface, z);
        if (surface > this.world.waterLevel && (type === 'grass' || type === 'sand')) {
          return { x, y: surface + 0.55, z };
        }
      }
    }
    return { x: playerSpawn.x + 3, y: playerSpawn.y, z: playerSpawn.z + 3 };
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
    this.updateTarget();
    const sky = this.atmosphere.update(delta);
    this.ui.setTime(sky.label);
    this.creature.update(delta, this.player.position);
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
