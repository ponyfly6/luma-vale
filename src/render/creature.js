import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

import { createRng } from '../core/random.js';

const GROUND_DECORATIONS = new Set(['flower', 'glow_shroom', 'sapling', 'pine_leaves']);
const TAU = Math.PI * 2;

const PETAL_PALETTE = [0xe58b76, 0xf2c56b, 0x99d8e8, 0xd89be8];
const MOSS_PALETTE = [0x52735d, 0x4d7755, 0x5d7a50, 0x476b63];

function seedToUint(seed) {
  const text = String(seed ?? 'mossling');
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0 || 1;
}

function angleDifference(target, current) {
  return ((target - current + Math.PI) % TAU + TAU) % TAU - Math.PI;
}

function damp(current, target, speed, delta) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-speed * delta));
}

function blockName(value) {
  if (value && typeof value === 'object') return String(value.type ?? value.id ?? value.name ?? '');
  return String(value ?? '');
}

export class VoxelCreature {
  constructor(scene, world, { x = 0, y = 1, z = 0 } = {}, seed = 1) {
    this.scene = scene;
    this.world = world;
    this.randomState = seedToUint(seed);
    this.time = this._random() * TAU;
    this.heading = this._random() * TAU;
    this.targetHeading = this.heading;
    this.behaviorTimer = 0;
    this.happyTimer = 0;
    this.idle = false;
    this.motion = 0;
    this.disposed = false;
    this.walkSpeed = 0.72 + (this._random() - 0.5) * 0.14;
    this.groundOffset = 0.51;
    this.scaleFactor = 0.88 + this._random() * 0.22;

    const mossColor = MOSS_PALETTE[Math.floor(this._random() * MOSS_PALETTE.length)];
    const petalColor = PETAL_PALETTE[Math.floor(this._random() * PETAL_PALETTE.length)];

    this.root = new THREE.Group();
    this.root.name = 'friendly-mossling';
    this.root.scale.setScalar(this.scaleFactor);
    this.group = this.root;
    this.geometry = new THREE.BoxGeometry(1, 1, 1);
    this.materials = {
      moss: new THREE.MeshLambertMaterial({ color: mossColor }),
      mossShade: new THREE.MeshLambertMaterial({ color: 0x38544b }),
      lichen: new THREE.MeshLambertMaterial({
        color: 0xd3d58d,
        emissive: new THREE.Color(0xbce95c),
        emissiveIntensity: 0,
      }),
      petal: new THREE.MeshLambertMaterial({
        color: petalColor,
        emissive: new THREE.Color(petalColor),
        emissiveIntensity: 0,
      }),
      sprout: new THREE.MeshLambertMaterial({ color: 0x70a889 }),
      eye: new THREE.MeshLambertMaterial({ color: 0x172d2d }),
      glint: new THREE.MeshBasicMaterial({ color: 0xf4f1cf, toneMapped: false }),
    };

    this.legs = [];
    this._buildMossling();

    const ground = this._groundHeight(x, z);
    this.root.position.set(
      Number.isFinite(x) ? x : 0,
      Number.isFinite(ground) ? ground : Number.isFinite(y) ? y : 1,
      Number.isFinite(z) ? z : 0,
    );
    this.root.rotation.y = this.heading;
    this.scene.add(this.root);
    this._chooseBehavior();
  }

  _random() {
    this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0;
    return this.randomState / 0x100000000;
  }

  _part(parent, material, scale, position) {
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.scale.set(...scale);
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  _buildMossling() {
    this.body = this._part(this.root, this.materials.moss, [0.92, 0.82, 0.7], [0, 0.82, 0]);
    this.bodyBaseY = this.body.position.y;
    this._part(this.root, this.materials.lichen, [0.48, 0.43, 0.035], [0, 0.82, 0.37]);

    const legPositions = [
      [-0.3, 0.43, 0.23],
      [0.3, 0.43, 0.23],
      [-0.3, 0.43, -0.23],
      [0.3, 0.43, -0.23],
    ];
    for (const [x, y, z] of legPositions) {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      this.root.add(pivot);
      this._part(pivot, this.materials.mossShade, [0.22, 0.43, 0.22], [0, -0.21, 0]);
      this.legs.push(pivot);
    }

    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, 1.27, 0.04);
    this.root.add(this.headPivot);
    this._part(this.headPivot, this.materials.moss, [0.78, 0.63, 0.65], [0, 0.08, 0]);

    for (const side of [-1, 1]) {
      this._part(this.headPivot, this.materials.lichen, [0.16, 0.17, 0.045], [side * 0.22, 0.16, 0.345]);
      this._part(this.headPivot, this.materials.eye, [0.075, 0.09, 0.035], [side * 0.22, 0.15, 0.386]);
      this._part(this.headPivot, this.materials.glint, [0.021, 0.025, 0.012], [side * 0.2, 0.18, 0.407]);
    }
    this._part(this.headPivot, this.materials.eye, [0.19, 0.045, 0.028], [0, -0.06, 0.37]);

    this.sproutPivot = new THREE.Group();
    this.sproutPivot.position.set(0, 0.47, 0);
    this.headPivot.add(this.sproutPivot);
    const leftStem = this._part(this.sproutPivot, this.materials.sprout, [0.1, 0.38, 0.1], [-0.12, 0.17, 0]);
    leftStem.rotation.z = 0.2;
    const rightStem = this._part(this.sproutPivot, this.materials.sprout, [0.1, 0.31, 0.1], [0.13, 0.13, 0]);
    rightStem.rotation.z = -0.26;
    const leftLeaf = this._part(this.sproutPivot, this.materials.petal, [0.31, 0.12, 0.22], [-0.28, 0.36, 0]);
    leftLeaf.rotation.z = -0.18;
    const rightLeaf = this._part(this.sproutPivot, this.materials.lichen, [0.29, 0.12, 0.21], [0.29, 0.29, 0]);
    rightLeaf.rotation.z = 0.2;

    this._part(this.root, this.materials.lichen, [0.25, 0.23, 0.25], [0, 0.87, -0.43]);
  }

  reactHappy() {
    this.happyTimer = 1.4;
    this.idle = false;
  }

  _insideWorld(x, z) {
    const gridX = Math.round(x);
    const gridZ = Math.round(z);
    if (typeof this.world?.inBounds === 'function') return this.world.inBounds(gridX, gridZ);

    const halfSize = Number(this.world?.halfSize);
    if (Number.isFinite(halfSize)) {
      return x > -halfSize + 0.75 && x < halfSize - 0.75 && z > -halfSize + 0.75 && z < halfSize - 0.75;
    }
    const size = Number(this.world?.size);
    return !Number.isFinite(size) || (x >= 0.75 && z >= 0.75 && x < size - 0.75 && z < size - 0.75);
  }

  _surfaceY(x, z, includeWater) {
    if (!this._insideWorld(x, z) || typeof this.world?.getSurfaceY !== 'function') return null;
    const value = this.world.getSurfaceY(Math.round(x), Math.round(z), { includeWater });
    return Number.isFinite(Number(value)) ? Number(value) : null;
  }

  _groundHeight(x, z) {
    const drySurface = this._surfaceY(x, z, false);
    if (!Number.isFinite(drySurface) || drySurface < 0) return null;

    const wetSurface = this._surfaceY(x, z, true);
    const waterLevel = Number(this.world?.waterLevel);
    if (Number.isFinite(wetSurface) && wetSurface > drySurface + 0.1) return null;
    if (
      Number.isFinite(waterLevel)
      && Number.isFinite(wetSurface)
      && drySurface < waterLevel
      && wetSurface >= waterLevel
    ) return null;

    let groundY = drySurface;
    if (typeof this.world?.get === 'function') {
      const gx = Math.round(x);
      const gz = Math.round(z);
      // A column can contain several canopy layers, then open air above the ground.
      let type = blockName(this.world.get(gx, groundY, gz));
      while (groundY >= 0 && (!type || type === 'air' || GROUND_DECORATIONS.has(type))) {
        groundY -= 1;
        type = blockName(this.world.get(gx, groundY, gz));
      }
      if (groundY < 0 || /water|river|ocean|leaves?|log|trunk/i.test(type)) return null;
    }

    return groundY + this.groundOffset;
  }

  _chooseBehavior() {
    this.behaviorTimer = 1.8 + this._random() * 3.4;
    this.idle = this._random() < 0.24;
    this.targetHeading += (this._random() - 0.5) * Math.PI * 1.55;
  }

  _animate(delta, moving, nightFactor = 0) {
    this.motion = damp(this.motion, moving ? 1 : 0, 8, delta);
    const happyHop = this.happyTimer > 0
      ? Math.abs(Math.sin(this.happyTimer * Math.PI * 3.5)) * 0.34
      : 0;
    const gait = Math.sin(this.time * 8.4);
    const legSwing = gait * 0.48 * this.motion;
    for (let index = 0; index < this.legs.length; index += 1) {
      this.legs[index].rotation.x = legSwing * (index === 0 || index === 3 ? 1 : -1);
    }

    this.body.position.y = this.bodyBaseY
      + happyHop
      + Math.abs(gait) * 0.035 * this.motion
      + Math.sin(this.time * 1.7) * 0.012;
    this.body.rotation.z = -gait * 0.025 * this.motion;
    this.headPivot.position.y = 1.27 + happyHop;
    this.headPivot.rotation.x = -Math.abs(gait) * 0.035 * this.motion + Math.sin(this.time * 1.1) * 0.025;
    this.headPivot.rotation.y = Math.sin(this.time * (this.idle ? 0.9 : 0.55)) * (this.idle ? 0.18 : 0.07);
    this.sproutPivot.rotation.z = Math.sin(this.time * (this.happyTimer > 0 ? 10 : 2.1)) * (this.happyTimer > 0 ? 0.22 : 0.075)
      + gait * 0.045 * this.motion;

    const glow = Math.max(nightFactor * 0.45, this.happyTimer > 0 ? 0.65 : 0);
    this.materials.lichen.emissiveIntensity = glow;
    this.materials.petal.emissiveIntensity = glow * 0.85;
  }

  update(delta, playerPosition, options = {}) {
    if (this.disposed) return;
    const stepDelta = THREE.MathUtils.clamp(Number.isFinite(delta) ? delta : 0, 0, 0.1);
    this.time += stepDelta;
    if (this.happyTimer > 0) this.happyTimer = Math.max(0, this.happyTimer - stepDelta);
    this.behaviorTimer -= stepDelta;
    if (this.behaviorTimer <= 0) this._chooseBehavior();

    const heldType = options?.heldType ?? null;
    const attracted = heldType === 'leaves' || heldType === 'sapling';
    const nightFactor = Number.isFinite(options?.nightFactor) ? options.nightFactor : 0;

    let playerDistance = Infinity;
    let awayX = 0;
    let awayZ = 0;
    if (playerPosition && Number.isFinite(playerPosition.x) && Number.isFinite(playerPosition.z)) {
      awayX = this.root.position.x - playerPosition.x;
      awayZ = this.root.position.z - playerPosition.z;
      playerDistance = Math.hypot(awayX, awayZ);

      if (attracted && playerDistance < 8.5 && playerDistance > 2.1) {
        const towardHeading = Math.atan2(-awayX, -awayZ);
        this.targetHeading += angleDifference(towardHeading, this.targetHeading) * Math.min(1, stepDelta * 4.2);
        this.idle = false;
      } else if (attracted && playerDistance <= 2.1) {
        const towardHeading = Math.atan2(-awayX, -awayZ);
        this.targetHeading += angleDifference(towardHeading, this.targetHeading) * Math.min(1, stepDelta * 4.2);
        this.idle = true;
      } else if (!attracted && playerDistance < 3.4 && playerDistance > 0.001) {
        const avoidHeading = Math.atan2(awayX, awayZ);
        this.targetHeading += angleDifference(avoidHeading, this.targetHeading) * Math.min(1, stepDelta * 3.2);
        this.idle = false;
      }
    }

    const turn = angleDifference(this.targetHeading, this.heading);
    this.heading += THREE.MathUtils.clamp(turn, -2.5 * stepDelta, 2.5 * stepDelta);
    this.root.rotation.y = this.heading;

    let moved = false;
    if (!this.idle && stepDelta > 0) {
      let directionX = Math.sin(this.heading);
      let directionZ = Math.cos(this.heading);
      if (!attracted && playerDistance < 3.4 && playerDistance > 0.001) {
        const strength = ((3.4 - playerDistance) / 3.4) * 0.8;
        directionX += (awayX / playerDistance) * strength;
        directionZ += (awayZ / playerDistance) * strength;
        const length = Math.hypot(directionX, directionZ) || 1;
        directionX /= length;
        directionZ /= length;
      }

      const speedBoost = attracted && playerDistance < 8.5 ? 1.35 : 1;
      const distance = this.walkSpeed * speedBoost * stepDelta;
      const nextX = this.root.position.x + directionX * distance;
      const nextZ = this.root.position.z + directionZ * distance;
      const currentGround = this._groundHeight(this.root.position.x, this.root.position.z);
      const nextGround = this._groundHeight(nextX, nextZ);

      if (Number.isFinite(nextGround) && (!Number.isFinite(currentGround) || Math.abs(nextGround - currentGround) <= 1.05)) {
        this.root.position.x = nextX;
        this.root.position.z = nextZ;
        this.root.position.y = damp(this.root.position.y, nextGround, 10, stepDelta);
        moved = true;
      } else {
        this.targetHeading += (this._random() < 0.5 ? -1 : 1) * (0.7 + this._random() * 0.8) * Math.PI;
        this.behaviorTimer = Math.min(this.behaviorTimer, 0.55);
      }
    }

    if (!moved) {
      const ground = this._groundHeight(this.root.position.x, this.root.position.z);
      if (Number.isFinite(ground)) this.root.position.y = damp(this.root.position.y, ground, 10, stepDelta);
    }
    this._animate(stepDelta, moved, nightFactor);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.remove(this.root);
    this.geometry.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
  }
}

export class SkyFlock {
  constructor(scene, worldSize, seed) {
    const random = createRng(seed);
    const count = 6 + Math.floor(random() * 5);
    this.radius = Math.max(12, worldSize * 0.35);
    this.time = random() * TAU;
    this.birds = Array.from({ length: count }, (_, i) => ({
      angle: i * 0.13 + random() * 0.08,
      radius: this.radius * (0.86 + random() * 0.28),
      altitude: 39 + random() * 6,
      wingPhase: random() * TAU,
      wingSpeed: 7 + random() * 3,
    }));
    this.pose = new THREE.Object3D();
    this.part = new THREE.Object3D();
    this.geometry = new THREE.BoxGeometry(1, 1, 1);
    this.material = new THREE.MeshLambertMaterial();
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, count * 5);
    this.mesh.name = 'vale-sky-flock';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const colors = [0xf1ede0, 0xffc77c, 0x425763, 0x607784, 0x607784];
    for (let i = 0; i < this.mesh.count; i += 1) {
      this.mesh.setColorAt(i, new THREE.Color(colors[i % 5]));
    }
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 42, 0), this.radius * 1.14 + 6);
    scene.add(this.mesh);
    this.update(0);
  }

  _setPart(index, x, y, z, width, height, depth, tilt = 0) {
    this.part.position.set(x, y, z);
    this.part.scale.set(width, height, depth);
    this.part.rotation.z = tilt;
    this.part.updateMatrix();
    this.part.matrix.premultiply(this.pose.matrix);
    this.mesh.setMatrixAt(index, this.part.matrix);
  }

  update(delta) {
    if (this.disposed) return;
    this.time += delta;
    const orbit = this.time * 3.6 / this.radius;
    for (let i = 0; i < this.birds.length; i += 1) {
      const bird = this.birds[i];
      const angle = orbit + bird.angle;
      const sin = Math.sin(angle);
      const cos = Math.cos(angle);
      this.pose.position.set(cos * bird.radius, bird.altitude + Math.sin(angle * 2), sin * bird.radius * 0.8);
      this.pose.rotation.set(0, Math.atan2(-sin, cos * 0.8), 0.13 + sin * 0.08, 'YXZ');
      this.pose.updateMatrix();

      const base = i * 5;
      this._setPart(base, 0, 0, 0, 0.24, 0.23, 0.75);
      this._setPart(base + 1, 0, 0.04, 0.41, 0.12, 0.09, 0.17);
      this._setPart(base + 2, 0, 0.02, -0.44, 0.37, 0.07, 0.26);
      const beat = this.time * bird.wingSpeed + bird.wingPhase;
      const glide = THREE.MathUtils.smoothstep(Math.sin(beat * 0.12), -0.4, 0.6);
      const flap = 0.12 + Math.sin(beat) * 0.65 * glide;
      const wingX = 0.09 + 0.4 * Math.cos(flap);
      const wingY = 0.04 + 0.4 * Math.sin(flap);
      this._setPart(base + 3, -wingX, wingY, 0, 0.8, 0.08, 0.25, -flap);
      this._setPart(base + 4, wingX, wingY, 0, 0.8, 0.08, 0.25, flap);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.material.dispose();
    this.geometry.dispose();
  }
}
