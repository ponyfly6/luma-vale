import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

import { pickVoxel } from '../core/picking.js';
import { createProceduralTexturePack } from './textures.js';

const DEFAULT_BLOCK_COLOR = 0x8aa06b;
const WATER_NAME = /water|river|ocean/i;
const MAX_PARTICLES = 96;
const CHUNK_SIZE = 16;
const MAX_LANTERN_LIGHTS = 8;
const LIGHT_CULL_DISTANCE = 30;

function isSmallPlant(type) {
  return type === 'flower' || type === 'glow_shroom';
}

function getBlockType(value) {
  if (value && typeof value === 'object') {
    return value.type ?? value.id ?? value.name;
  }
  return value;
}

function getBlockDefinition(blockDefs, type) {
  if (blockDefs instanceof Map) return blockDefs.get(type) ?? {};
  return blockDefs?.[type] ?? {};
}

function isWater(type, definition) {
  return WATER_NAME.test(String(type)) || WATER_NAME.test(String(definition?.label ?? ''));
}

function coordinateNoise(x, y, z) {
  let hash = Math.imul(x | 0, 0x1f123bb5);
  hash ^= Math.imul(y | 0, 0x5f356495);
  hash ^= Math.imul(z | 0, 0x6c8e9cf5);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash ^= hash >>> 12;
  return (hash >>> 0) / 0xffffffff;
}

function dominantAxisNormal(source, target) {
  const sourceX = source?.x ?? 0;
  const sourceY = source?.y ?? 0;
  const sourceZ = source?.z ?? 0;
  target.set(0, 0, 0);
  if (!source) return target;

  const x = Math.abs(sourceX);
  const y = Math.abs(sourceY);
  const z = Math.abs(sourceZ);
  if (x >= y && x >= z) target.x = Math.sign(sourceX) || 1;
  else if (y >= z) target.y = Math.sign(sourceY) || 1;
  else target.z = Math.sign(sourceZ) || 1;
  return target;
}

export class VoxelRenderer {
  constructor(scene, world, blockDefs = {}) {
    this.scene = scene;
    this.world = world;
    this.blockDefs = blockDefs;
    this.meshes = [];
    this.chunks = new Map();
    this.materialCache = new Map();
    this.texturedTypes = new Set();
    this.nearestLights = new Array(MAX_LANTERN_LIGHTS);
    this.lightDistances = new Float64Array(MAX_LANTERN_LIGHTS);
    this.disposed = false;
    this.elapsed = 0;

    this.texturePack = typeof document !== 'undefined' ? createProceduralTexturePack() : null;
    this.swatchUrls = this.texturePack?.swatchUrls ?? {};

    this.blockGeometry = new THREE.BoxGeometry(1, 1, 1);
    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._instanceMatrix = new THREE.Matrix4();
    this._worldMatrix = new THREE.Matrix4();
    this._normalMatrix = new THREE.Matrix3();
    this._normal = new THREE.Vector3();

    const outlineBox = new THREE.BoxGeometry(1.016, 1.016, 1.016);
    this.targetGeometry = new THREE.EdgesGeometry(outlineBox);
    outlineBox.dispose();
    this.targetMaterial = new THREE.LineBasicMaterial({
      color: 0xe8ff9b,
      transparent: true,
      opacity: 0.92,
      depthTest: true,
      toneMapped: false,
    });
    this.targetOutline = new THREE.LineSegments(this.targetGeometry, this.targetMaterial);
    this.targetOutline.name = 'voxel-target-outline';
    this.targetOutline.renderOrder = 10;
    this.targetOutline.visible = false;
    this.scene.add(this.targetOutline);

    this.previewMaterial = new THREE.MeshBasicMaterial({
      color: 0xd9ff77,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      toneMapped: false,
    });
    this.placementPreview = new THREE.Mesh(this.blockGeometry, this.previewMaterial);
    this.placementPreview.name = 'voxel-placement-preview';
    this.placementPreview.scale.setScalar(0.992);
    this.placementPreview.renderOrder = 9;
    this.placementPreview.visible = false;
    this.scene.add(this.placementPreview);

    this._initParticles();
    this._initLanternLights();
    this.rebuild();
    this.scene.dispatchEvent({ type: 'voxel-world-ready', world });
  }

  _initParticles() {
    this.particleGeometry = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    this.particleMaterial = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(
      this.particleGeometry,
      this.particleMaterial,
      MAX_PARTICLES,
    );
    this.particleMesh.name = 'voxel-break-particles';
    this.particleMesh.frustumCulled = false;
    this.particleMesh.castShadow = false;
    this.particleMesh.receiveShadow = false;
    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      life: 0,
      maxLife: 0.5,
      scale: 0,
    }));

    this._dummy.position.set(0, -999, 0);
    this._dummy.scale.setScalar(0.0001);
    this._dummy.updateMatrix();
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      this.particleMesh.setMatrixAt(i, this._dummy.matrix);
      this.particleMesh.setColorAt(i, this._color.setHex(0xffffff));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particleMesh);
  }

  _initLanternLights() {
    this.lanternLights = Array.from({ length: MAX_LANTERN_LIGHTS }, (_, idx) => {
      const light = new THREE.PointLight(0xffcf78, 0, 12, 1.85);
      light.name = `lantern-light-${idx}`;
      light.visible = false;
      this.scene.add(light);
      return light;
    });
  }

  _definition(type) {
    return getBlockDefinition(this.blockDefs, type);
  }

  _makeMaterial(type) {
    if (this.materialCache.has(type)) {
      return this.materialCache.get(type);
    }

    const definition = this._definition(type);
    const water = isWater(type, definition);
    const textures = this.texturePack?.textures;
    const cutout = isSmallPlant(type) || type === 'pine_leaves';
    const alphaTest = cutout ? 0.45 : Number(definition.alphaTest) || 0;
    const transparent = water
      || (alphaTest === 0 && (definition.transparent === true || Number(definition.opacity) < 1));
    const opacity = Number.isFinite(Number(definition.opacity))
      ? THREE.MathUtils.clamp(Number(definition.opacity), 0, 1)
      : water
        ? 0.66
        : 1;

    const baseOptions = {
      color: 0xffffff,
      transparent,
      opacity,
      alphaTest,
      emissive: definition.emissive ? new THREE.Color(definition.emissive) : new THREE.Color(0x000000),
      emissiveIntensity: Number(definition.emissiveIntensity) || 0,
    };

    if (type === 'pine_leaves' || type === 'leaves') {
      baseOptions.emissive.setHex(type === 'pine_leaves' ? 0x285c42 : 0x1f3c1b);
      baseOptions.emissiveIntensity = 0.35;
    } else if (type === 'glow_shroom') {
      baseOptions.emissive.set(definition.emissive ?? 0x6df5c8);
      baseOptions.emissiveIntensity = definition.emissiveIntensity || 0.8;
      baseOptions.emissiveMap = textures?.glow_shroom ?? null;
    }

    let material;
    if (textures && type === 'grass') {
      const sideMat = new THREE.MeshLambertMaterial({ ...baseOptions, map: textures.grassSide });
      const topMat = new THREE.MeshLambertMaterial({ ...baseOptions, map: textures.grassTop });
      const bottomMat = new THREE.MeshLambertMaterial({ ...baseOptions, map: textures.dirt });
      material = [sideMat, sideMat, topMat, bottomMat, sideMat, sideMat];
      this.texturedTypes.add(type);
    } else if (textures && type === 'log') {
      const sideMat = new THREE.MeshLambertMaterial({ ...baseOptions, map: textures.logSide });
      const topMat = new THREE.MeshLambertMaterial({ ...baseOptions, map: textures.logTop });
      material = [sideMat, sideMat, topMat, topMat, sideMat, sideMat];
      this.texturedTypes.add(type);
    } else if (textures && type === 'lantern') {
      const sideMat = new THREE.MeshLambertMaterial({
        ...baseOptions,
        map: textures.lanternSide,
        emissiveMap: textures.lanternSide,
      });
      const capMat = new THREE.MeshLambertMaterial({
        ...baseOptions,
        map: textures.lanternCap,
        emissiveMap: textures.lanternCap,
      });
      material = [sideMat, sideMat, capMat, capMat, sideMat, sideMat];
      this.texturedTypes.add(type);
    } else if (water) {
      material = new THREE.MeshLambertMaterial({
        ...baseOptions,
        map: textures?.water ?? null,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      if (textures?.water) this.texturedTypes.add(type);
    } else if (textures && (type === 'flower' || type === 'glow_shroom' || type === 'sapling')) {
      const sideMat = new THREE.MeshLambertMaterial({
        ...baseOptions,
        map: textures[type],
        depthWrite: !transparent,
        side: THREE.DoubleSide,
      });
      const hiddenCap = new THREE.MeshBasicMaterial({ visible: false });
      material = [sideMat, sideMat, hiddenCap, hiddenCap, sideMat, sideMat];
      this.texturedTypes.add(type);
    } else {
      const doubleSide = cutout || type === 'leaves' || type === 'sapling' || type === 'glass';
      material = new THREE.MeshLambertMaterial({
        ...baseOptions,
        map: textures?.[type] ?? null,
        depthWrite: !transparent,
        side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      });
      if (textures?.[type]) this.texturedTypes.add(type);
    }

    this.materialCache.set(type, material);
    return material;
  }

  _removeMesh(mesh) {
    this.scene.remove(mesh);
    mesh.dispose();
    this.meshes.splice(this.meshes.indexOf(mesh), 1);
  }

  _clearMeshes() {
    for (const mesh of this.meshes) {
      this.scene.remove(mesh);
      mesh.dispose();
    }
    this.meshes.length = 0;
    this.chunks.clear();
  }

  _buildTypeMesh(chunk, type, group) {
    const { blocks } = group;
    const definition = this._definition(type);
    const water = isWater(type, definition);
    const sapling = type === 'sapling';
    const plant = isSmallPlant(type);
    let mesh = group.mesh;
    if (mesh && mesh.instanceMatrix.count < blocks.length) {
      this._removeMesh(mesh);
      mesh = null;
    }
    if (!mesh) {
      const material = this._makeMaterial(type);
      // Leave a little capacity for subsequent placements in this chunk.
      mesh = new THREE.InstancedMesh(this.blockGeometry, material, Math.ceil(blocks.length * 1.125));
      mesh.name = `voxel-instances-${type}-${chunk.cx},${chunk.cz}`;
      mesh.userData.blockType = type;
      mesh.castShadow = !water && !plant && !sapling && type !== 'glass';
      mesh.receiveShadow = !water;
      mesh.renderOrder = water ? 2 : type === 'glass' ? 3 : 0;
      mesh.boundingBox = new THREE.Box3();
      mesh.boundingSphere = new THREE.Sphere();
      this.meshes.push(mesh);
      group.mesh = mesh;
      this.scene.add(mesh);
    }
    const width = plant ? 0.58 : sapling ? 0.68 : 1;
    const height = plant ? 0.68 : sapling ? 0.84 : water ? 0.85 : 1;
    const yOffset = (height - 1) / 2;
    const matrix = this._instanceMatrix.makeScale(width, height, width);
    const textured = this.texturedTypes.has(type);
    const bounds = mesh.boundingBox.makeEmpty();
    const center = this._dummy.position;
    for (let i = 0; i < blocks.length; i += 1) {
      const { x, y, z } = blocks[i];
      center.set(x, y + yOffset, z);
      bounds.expandByPoint(center);
      mesh.setMatrixAt(i, matrix.setPosition(center));
      const variation = coordinateNoise(x, y, z) - 0.5;
      if (textured) {
        this._color.setScalar(0.97 + variation * 0.09);
      } else {
        this._color.set(definition.color ?? DEFAULT_BLOCK_COLOR);
        this._color.offsetHSL(variation * 0.012, variation * 0.025, variation * 0.11);
      }
      mesh.setColorAt(i, this._color);
    }
    bounds.expandByVector(center.set(width / 2, height / 2, width / 2));
    bounds.getBoundingSphere(mesh.boundingSphere);
    mesh.count = blocks.length;
    mesh.userData.blocks = blocks;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  }

  _rebuildChunk(cx, cz, filter) {
    const { world } = this;
    const half = world.size / 2;
    const startX = Math.max(-half, cx * CHUNK_SIZE);
    const startZ = Math.max(-half, cz * CHUNK_SIZE);
    const endX = Math.min(half, (cx + 1) * CHUNK_SIZE);
    const endZ = Math.min(half, (cz + 1) * CHUNK_SIZE);
    const key = `${cx},${cz}`;
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = { cx, cz, groups: new Map(), lights: [] };
      this.chunks.set(key, chunk);
    }
    for (const group of chunk.groups.values()) {
      group.count = 0;
      group.changed = false;
    }
    chunk.lights.length = 0;
    for (let y = 0; y < world.maxHeight; y += 1) {
      for (let z = startZ; z < endZ; z += 1) {
        for (let x = startX; x < endX; x += 1) {
          const type = getBlockType(world.get(x, y, z));
          if (!type || type === 'air') continue;
          if (type === 'lantern' || type === 'glow_shroom') chunk.lights.push({ x, y, z, type });
          if ((filter && !filter.has(type)) || !world.isExposed(x, y, z)) continue;
          let group = chunk.groups.get(type);
          if (!group) {
            group = { mesh: null, blocks: [], count: 0, changed: true };
            chunk.groups.set(type, group);
          }
          // Stable grid order lets unmodified types keep their buffers and GPU upload.
          const block = group.blocks[group.count];
          if (!block) {
            group.blocks.push({ x, y, z, type });
            group.changed = true;
          } else if (block.x !== x || block.y !== y || block.z !== z) {
            block.x = x;
            block.y = y;
            block.z = z;
            group.changed = true;
          }
          group.count += 1;
        }
      }
    }
    for (const [type, group] of chunk.groups) {
      if (filter && !filter.has(type)) continue;
      if (group.count === 0) {
        this._removeMesh(group.mesh);
        chunk.groups.delete(type);
      } else if (group.changed || group.count !== group.blocks.length) {
        group.blocks.length = group.count;
        this._buildTypeMesh(chunk, type, group);
      }
    }
  }

  rebuild(dirtyTypes = null, dirtyCoords = null) {
    if (this.disposed) return this;
    const half = this.world.size / 2;
    const first = Math.floor(-half / CHUNK_SIZE);
    const last = Math.floor((half - 1) / CHUNK_SIZE);
    if (dirtyCoords == null) {
      const filter = dirtyTypes ? new Set(dirtyTypes) : null;
      if (!filter) this._clearMeshes();
      for (let cz = first; cz <= last; cz += 1) {
        for (let cx = first; cx <= last; cx += 1) this._rebuildChunk(cx, cz, filter);
      }
      return this;
    }

    const dirty = new Map();
    const mark = (cx, cz) => {
      if (cx >= first && cx <= last && cz >= first && cz <= last) {
        dirty.set(`${cx},${cz}`, [cx, cz]);
      }
    };
    for (const { x, z } of Array.isArray(dirtyCoords) ? dirtyCoords : [dirtyCoords]) {
      if (x < -half || x >= half || z < -half || z >= half) continue;
      const cx = Math.floor(x / CHUNK_SIZE);
      const cz = Math.floor(z / CHUNK_SIZE);
      const localX = x - cx * CHUNK_SIZE;
      const localZ = z - cz * CHUNK_SIZE;
      mark(cx, cz);
      if (localX === 0) mark(cx - 1, cz);
      if (localX === CHUNK_SIZE - 1) mark(cx + 1, cz);
      if (localZ === 0) mark(cx, cz - 1);
      if (localZ === CHUNK_SIZE - 1) mark(cx, cz + 1);
    }
    // A removed block may reveal any neighboring material.
    for (const [cx, cz] of dirty.values()) this._rebuildChunk(cx, cz, null);
    return this;
  }

  spawnBurst(x, y, z, colorHex = '#8aa06b', count = 12, upward = 2.6) {
    if (this.disposed) return;
    let spawned = 0;
    this._color.set(colorHex);

    for (let i = 0; i < MAX_PARTICLES && spawned < count; i += 1) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.55;
      p.y = y + (Math.random() - 0.5) * 0.55;
      p.z = z + (Math.random() - 0.5) * 0.55;
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.9 + Math.random() * 2.1;
      p.vx = Math.cos(angle) * speed;
      p.vy = upward * (0.55 + Math.random() * 0.7);
      p.vz = Math.sin(angle) * speed;
      p.rx = Math.random() * 4;
      p.ry = Math.random() * 4;
      p.life = 0;
      p.maxLife = 0.36 + Math.random() * 0.28;
      p.scale = 0.75 + Math.random() * 0.65;
      const shade = 0.85 + Math.random() * 0.28;
      this.particleMesh.setColorAt(
        i,
        new THREE.Color(this._color.r * shade, this._color.g * shade, this._color.b * shade),
      );
      spawned += 1;
    }

    if (spawned > 0 && this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  update(delta = 0, playerPosition = null) {
    if (this.disposed) return;
    const dt = Math.min(Math.max(delta, 0), 0.1);
    this.elapsed += dt;

    // Gentle water UV shimmer
    const waterTex = this.texturePack?.textures?.water;
    if (waterTex) {
      waterTex.offset.x = (this.elapsed * 0.045) % 1;
      waterTex.offset.y = (this.elapsed * 0.025) % 1;
    }

    // Update break/sparkle particles
    let dirtyParticles = false;
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirtyParticles = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this._dummy.position.set(0, -999, 0);
        this._dummy.scale.setScalar(0.0001);
        this._dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }

      p.vy -= 13.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rx += 5.5 * dt;
      p.ry += 4.2 * dt;
      const remain = 1 - p.life / p.maxLife;
      this._dummy.position.set(p.x, p.y, p.z);
      this._dummy.rotation.set(p.rx, p.ry, 0);
      this._dummy.scale.setScalar(p.scale * remain);
      this._dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (dirtyParticles) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }

    this._updateLights(playerPosition);
  }

  _updateLights(playerPosition) {
    const px = playerPosition?.x ?? 0;
    const py = playerPosition?.y ?? 10;
    const pz = playerPosition?.z ?? 0;
    const radius = LIGHT_CULL_DISTANCE;
    const distances = this.lightDistances;
    const nearest = this.nearestLights;
    distances.fill(Infinity);
    nearest.fill(null);
    for (let cz = Math.floor((pz - radius) / CHUNK_SIZE); cz <= Math.floor((pz + radius) / CHUNK_SIZE); cz += 1) {
      for (let cx = Math.floor((px - radius) / CHUNK_SIZE); cx <= Math.floor((px + radius) / CHUNK_SIZE); cx += 1) {
        const chunk = this.chunks.get(`${cx},${cz}`);
        if (!chunk) continue;
        for (const pos of chunk.lights) {
          const distance = (pos.x - px) ** 2 + (pos.y - py) ** 2 + (pos.z - pz) ** 2;
          let i = nearest.length - 1;
          if (distance > radius * radius || distance >= distances[i]) continue;
          while (i > 0 && distance < distances[i - 1]) {
            distances[i] = distances[i - 1];
            nearest[i] = nearest[i - 1];
            i -= 1;
          }
          distances[i] = distance;
          nearest[i] = pos;
        }
      }
    }
    for (let i = 0; i < nearest.length; i += 1) {
      const pos = nearest[i];
      const light = this.lanternLights[i];
      light.visible = Boolean(pos);
      if (!pos) continue;
      const mushroom = pos.type === 'glow_shroom';
      light.position.set(pos.x, pos.y + 0.15, pos.z);
      light.color.setHex(mushroom ? 0x6df5c8 : 0xffcf78);
      light.distance = mushroom ? 9 : 12;
      const flicker = Math.sin(this.elapsed * 4.7 + i * 2.1) * 0.14
        + Math.sin(this.elapsed * 9.3 + i * 1.3) * 0.06;
      light.intensity = (mushroom ? 1.8 : 2.4) + flicker;
    }
  }

  raycast(raycaster) {
    if (!raycaster || this.disposed || this.meshes.length === 0) return null;

    if (Number.isFinite(raycaster.far) && this.world.get && this.world.isExposed) {
      return pickVoxel(this.world, raycaster.ray, raycaster.near, raycaster.far);
    }

    const intersections = raycaster.intersectObjects(this.meshes, false);
    for (const intersection of intersections) {
      const instanceId = intersection.instanceId;
      if (!Number.isInteger(instanceId)) continue;

      const blocks = intersection.object.userData.blocks;
      const block = blocks?.[instanceId];
      if (!block || isWater(block.type, this._definition(block.type))) continue;

      intersection.object.getMatrixAt(instanceId, this._instanceMatrix);
      this._worldMatrix.multiplyMatrices(intersection.object.matrixWorld, this._instanceMatrix);
      this._normalMatrix.getNormalMatrix(this._worldMatrix);
      this._normal.copy(intersection.face?.normal ?? new THREE.Vector3(0, 1, 0));
      this._normal.applyNormalMatrix(this._normalMatrix);
      dominantAxisNormal(this._normal, this._normal);

      return {
        block: { x: block.x, y: block.y, z: block.z, type: block.type },
        normal: { x: this._normal.x, y: this._normal.y, z: this._normal.z },
        distance: intersection.distance,
      };
    }

    return null;
  }

  setTarget(hit, placementCoords = null) {
    if (!hit?.block || this.disposed) {
      this.clearTarget();
      return;
    }

    const { x, y, z } = hit.block;
    this.targetOutline.position.set(x, y, z);
    this.targetOutline.visible = true;

    if (placementCoords) {
      this.placementPreview.position.set(placementCoords.x, placementCoords.y, placementCoords.z);
      this.placementPreview.visible = true;
    } else {
      this.placementPreview.visible = false;
    }
  }

  clearTarget() {
    if (this.targetOutline) this.targetOutline.visible = false;
    if (this.placementPreview) this.placementPreview.visible = false;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this._clearMeshes();
    for (const material of this.materialCache.values()) {
      const list = Array.isArray(material) ? new Set(material) : [material];
      for (const item of list) item?.dispose?.();
    }
    this.materialCache.clear();
    this.texturePack?.dispose?.();
    this.scene.remove(this.targetOutline, this.placementPreview, this.particleMesh);
    for (const light of this.lanternLights) this.scene.remove(light);
    this.blockGeometry.dispose();
    this.targetGeometry.dispose();
    this.targetMaterial.dispose();
    this.previewMaterial.dispose();
    this.particleGeometry.dispose();
    this.particleMaterial.dispose();
    this.particleMesh.dispose?.();
  }
}
