import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

const DEFAULT_BLOCK_COLOR = 0x8aa06b;
const WATER_NAME = /water|river|ocean/i;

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

function coordinatesFromEntry(key, value) {
  if (typeof key === 'string') {
    const coordinates = key.split(',').map(Number);
    if (coordinates.length === 3 && coordinates.every(Number.isFinite)) {
      return coordinates;
    }
  }

  if (value && typeof value === 'object') {
    const coordinates = [Number(value.x), Number(value.y), Number(value.z)];
    if (coordinates.every(Number.isFinite)) return coordinates;
  }

  return null;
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
    this.meshByType = new Map();
    this.instanceBlocks = new Map();
    this.disposed = false;

    this.blockGeometry = new THREE.BoxGeometry(1, 1, 1);
    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._instanceMatrix = new THREE.Matrix4();
    this._worldMatrix = new THREE.Matrix4();
    this._normalMatrix = new THREE.Matrix3();
    this._normal = new THREE.Vector3();

    const outlineBox = new THREE.BoxGeometry(1.035, 1.035, 1.035);
    this.targetGeometry = new THREE.EdgesGeometry(outlineBox);
    outlineBox.dispose();
    this.targetMaterial = new THREE.LineBasicMaterial({
      color: 0xe8ff9b,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      toneMapped: false,
    });
    this.targetOutline = new THREE.LineSegments(this.targetGeometry, this.targetMaterial);
    this.targetOutline.name = 'voxel-target-outline';
    this.targetOutline.renderOrder = 10;
    this.targetOutline.visible = false;
    this.scene.add(this.targetOutline);

    this.rebuild();
  }

  _definition(type) {
    return getBlockDefinition(this.blockDefs, type);
  }

  _makeMaterial(type) {
    const definition = this._definition(type);
    const water = isWater(type, definition);
    const transparent = water || definition.transparent === true || Number(definition.opacity) < 1;
    const opacity = Number.isFinite(Number(definition.opacity))
      ? THREE.MathUtils.clamp(Number(definition.opacity), 0, 1)
      : water
        ? 0.66
        : 1;

    const materialOptions = {
      color: 0xffffff,
      transparent,
      opacity,
    };

    if (water) {
      return new THREE.MeshLambertMaterial({
        ...materialOptions,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
    }

    return new THREE.MeshLambertMaterial({
      ...materialOptions,
      depthWrite: !transparent,
      side: THREE.FrontSide,
    });
  }

  _clearMeshes() {
    for (const mesh of this.meshes) {
      this.scene.remove(mesh);
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) material?.dispose?.();
      mesh.dispose?.();
    }
    this.meshes.length = 0;
    this.meshByType.clear();
    this.instanceBlocks.clear();
  }

  rebuild() {
    if (this.disposed) return this;
    this._clearMeshes();

    const groupedBlocks = new Map();
    if (!(this.world?.blocks instanceof Map)) return this;

    for (const [key, value] of this.world.blocks) {
      const type = getBlockType(value);
      if (type == null || String(type).toLowerCase() === 'air') continue;

      const coordinates = coordinatesFromEntry(key, value);
      if (!coordinates) continue;
      const [x, y, z] = coordinates;
      if (typeof this.world.isExposed === 'function' && !this.world.isExposed(x, y, z)) continue;

      if (!groupedBlocks.has(type)) groupedBlocks.set(type, []);
      groupedBlocks.get(type).push({ x, y, z, type });
    }

    const groups = [...groupedBlocks.entries()].sort(([a], [b]) => String(a).localeCompare(String(b)));
    for (const [type, blocks] of groups) {
      const definition = this._definition(type);
      const water = isWater(type, definition);
      const mesh = new THREE.InstancedMesh(this.blockGeometry, this._makeMaterial(type), blocks.length);
      mesh.name = `voxel-instances-${String(type)}`;
      mesh.userData.blockType = type;
      mesh.userData.blocks = blocks;
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      mesh.castShadow = !water && definition.solid !== false;
      mesh.receiveShadow = !water;
      mesh.renderOrder = water ? 2 : 0;

      for (let instanceId = 0; instanceId < blocks.length; instanceId += 1) {
        const block = blocks[instanceId];
        this._dummy.position.set(block.x, block.y - (water ? 0.075 : 0), block.z);
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.scale.set(1, water ? 0.85 : 1, 1);
        this._dummy.updateMatrix();
        mesh.setMatrixAt(instanceId, this._dummy.matrix);

        const variation = coordinateNoise(block.x, block.y, block.z) - 0.5;
        this._color.set(definition.color ?? DEFAULT_BLOCK_COLOR);
        this._color.offsetHSL(variation * 0.012, variation * 0.025, variation * 0.11);
        mesh.setColorAt(instanceId, this._color);
      }

      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();

      this.meshes.push(mesh);
      this.meshByType.set(type, mesh);
      this.instanceBlocks.set(mesh, blocks);
      this.scene.add(mesh);
    }

    return this;
  }

  raycast(raycaster) {
    if (!raycaster || this.disposed || this.meshes.length === 0) return null;

    const intersections = raycaster.intersectObjects(this.meshes, false);
    for (const intersection of intersections) {
      const instanceId = intersection.instanceId;
      if (!Number.isInteger(instanceId)) continue;

      const blocks = this.instanceBlocks.get(intersection.object);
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

  setTarget(hit) {
    if (!hit?.block || this.disposed) {
      this.clearTarget();
      return;
    }

    const { x, y, z } = hit.block;
    this.targetOutline.position.set(x, y, z);
    this.targetOutline.visible = true;
  }

  clearTarget() {
    if (this.targetOutline) this.targetOutline.visible = false;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this._clearMeshes();
    this.scene.remove(this.targetOutline);
    this.blockGeometry.dispose();
    this.targetGeometry.dispose();
    this.targetMaterial.dispose();
  }
}
